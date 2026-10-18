import asyncio
import base64
import contextlib
import json
import os
import time
from pathlib import Path
from typing import Any, Optional

try:
    import tomllib
except ImportError:
    tomllib = None

from ._cli_common import (
    AGENT_GUIDE,
    TOOL_RESULT_CAP,
    normalize_usage,
    run_cli_turn,
)
from ._cli_provider import CliProvider, find_cli, npm_argv
from .providers import (
    BotEvent,
    EmitFn,
    ProviderCaps,
    TurnHandle,
    TurnRequest,
    TurnResult,
)

_MCP_TOOL_TIMEOUT_SEC = 600

_MEDIA_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


APP_COMMANDS = (
    Path("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"),
    Path("/Applications/ChatGPT.app/Contents/Resources/codex"),
)


def resolve_codex_command() -> Optional[list[str]]:
    found = find_cli("codex", *APP_COMMANDS, Path.home() / ".codex" / "bin" / "codex")
    return npm_argv(found, "@openai/codex", "bin/codex.js") if found else None


_AGENT_INSTRUCTIONS = (
    "# ComfyReel Agent\n\n" + AGENT_GUIDE + "\n\n"
    "Do not use shell, file, web, or desktop-control tools; everything goes "
    "through the comfyreel MCP tools.\n"
)


def read_codex_config() -> dict:
    cfg = Path.home() / ".codex" / "config.toml"
    if tomllib is None or not cfg.exists():
        return {}
    try:
        return tomllib.loads(cfg.read_text(encoding="utf-8", errors="ignore"))
    except (OSError, tomllib.TOMLDecodeError):
        return {}


def write_agent_instructions(home: str) -> Path:
    path = Path(home) / "AGENTS.md"
    try:
        existing = path.read_text(encoding="utf-8") if path.exists() else ""
    except OSError:
        existing = ""
    if existing != _AGENT_INSTRUCTIONS:
        path.write_text(_AGENT_INSTRUCTIONS, encoding="utf-8")
    return path


def _flatten_mcp_content(content: Any) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, dict):
                if block.get("type") == "text" or "text" in block:
                    parts.append(str(block.get("text") or ""))
                else:
                    parts.append(json.dumps(block, ensure_ascii=False))
            elif isinstance(block, str):
                parts.append(block)
            else:
                parts.append(json.dumps(block, ensure_ascii=False))
        return "\n".join(parts)
    return json.dumps(content, ensure_ascii=False)


def _tool_error_text(item: dict) -> str:
    error = item.get("error")
    if isinstance(error, dict):
        for key in ("message", "error", "detail"):
            value = error.get(key)
            if value:
                return str(value)
        return json.dumps(error, ensure_ascii=False)
    if error:
        return str(error)

    result = item.get("result")
    if isinstance(result, dict):
        text = _flatten_mcp_content(result.get("content"))
        if text:
            return text
        for key in ("message", "error", "detail"):
            value = result.get(key)
            if value:
                return str(value)
        return json.dumps(result, ensure_ascii=False)
    if result:
        return str(result)
    return "tool failed"


class _CodexStreamParser:
    def __init__(self) -> None:
        self.session_id: Optional[str] = None
        self.result_error: str = ""
        self.result_seen = False
        self.usage: Optional[dict] = None
        self._text_emitted: dict[str, int] = {}
        self._tool_names: dict[str, str] = {}
        self._emitted_tool_use: set[str] = set()

    def parse_line(self, line: str) -> list[BotEvent]:
        line = line.strip()
        if not line:
            return []
        try:
            data = json.loads(line)
        except ValueError:
            return []
        if not isinstance(data, dict):
            return []
        event_type = data.get("type")
        if event_type == "thread.started":
            self.session_id = str(data.get("thread_id") or self.session_id or "")
            return []
        if event_type == "turn.completed":
            self.result_seen = True
            self.usage = normalize_usage(data.get("usage")) or self.usage
            return []
        if event_type == "turn.failed":
            self.result_seen = True
            err = (data.get("error") or {}).get("message") or "turn failed"
            self.result_error = str(err)
            return []
        if event_type == "error":
            self.result_error = str(data.get("message") or "error")
            return []
        if event_type in ("item.started", "item.updated", "item.completed"):
            return self._parse_item(data.get("item") or {})
        return []

    def _parse_item(self, item: dict) -> list[BotEvent]:
        item_type = item.get("type")
        item_id = str(item.get("id") or "")

        if item_type == "agent_message":
            text = str(item.get("text") or "")
            emitted = self._text_emitted.get(item_id, 0)
            delta = text[emitted:] if len(text) >= emitted else text
            self._text_emitted[item_id] = len(text)
            return [BotEvent(t="delta", text=delta)] if delta else []

        if item_type == "mcp_tool_call":
            name = str(item.get("tool") or "")
            arguments = item.get("arguments") or {}
            status = item.get("status")
            is_terminal = status in ("completed", "failed") or bool(
                item.get("result") or item.get("error"))
            if not is_terminal:
                if item_id and item_id in self._emitted_tool_use:
                    return []
                if item_id:
                    self._emitted_tool_use.add(item_id)
                    self._tool_names[item_id] = name
                if not isinstance(arguments, dict):
                    arguments = {}
                return [BotEvent(t="tool_use", name=name, input=arguments,
                                 id=item_id)]
            if item.get("error") or status == "failed":
                return [BotEvent(
                    t="tool_result",
                    name=name or self._tool_names.get(item_id, ""),
                    text=_tool_error_text(item)[:TOOL_RESULT_CAP],
                    id=item_id,
                    is_error=True,
                )]
            result = item.get("result") or {}
            text = _flatten_mcp_content(result.get("content"))
            if not text and result.get("structured_content") is not None:
                text = json.dumps(result["structured_content"], ensure_ascii=False)
            return [BotEvent(
                t="tool_result",
                name=name or self._tool_names.get(item_id, ""),
                text=text[:TOOL_RESULT_CAP],
                id=item_id,
            )]

        return []


class CodexCodeProvider(CliProvider):
    id = "codex"
    label = "Codex"
    exe = "codex"

    def capabilities(self) -> ProviderCaps:
        return ProviderCaps(stateful=True, tools="mcp", attachments=True)

    def command(self) -> Optional[list[str]]:
        return resolve_codex_command()

    def _resolve_home(self) -> str:
        home = super()._resolve_home()
        write_agent_instructions(home)
        return home

    def logged_in(self) -> bool:
        try:
            if (Path.home() / ".codex" / "auth.json").stat().st_size > 2:
                return True
        except OSError:
            pass
        providers = read_codex_config().get("model_providers") or {}
        if not isinstance(providers, dict):
            return False
        credential_keys = {
            "api_key", "experimental_bearer_token", "bearer_token", "access_token",
        }
        for provider in providers.values():
            if isinstance(provider, dict) and credential_keys.intersection(provider):
                return True
        return False

    async def list_models(self) -> list[str]:
        def read() -> list[str]:
            model = read_codex_config().get("model")
            return [str(model)] if model else []
        return await asyncio.to_thread(read)

    def _mcp_lockdown_args(self) -> list[str]:
        args: list[str] = []
        servers = read_codex_config().get("mcp_servers") or {}
        if not isinstance(servers, dict):
            return args
        for server_id in servers:
            if server_id != "comfyreel":
                args += ["-c", f"mcp_servers.{server_id}.enabled=false"]
        return args

    def _write_attachment(self, home: str, data: str, media_type: str,
                          index: int) -> Optional[str]:
        try:
            raw = base64.b64decode(data)
        except ValueError:
            return None
        if not raw:
            return None
        out_dir = os.path.join(home, "attachments")
        os.makedirs(out_dir, exist_ok=True)
        ext = _MEDIA_EXT.get(media_type, ".bin")
        path = os.path.join(
            out_dir, f"att-{int(time.time() * 1000)}-{index}{ext}")
        with open(path, "wb") as fh:
            fh.write(raw)
        return path

    def _build_argv(self, turn: TurnRequest, home: str) -> tuple[list[str], list[str]]:
        argv = self._argv()
        flags = ["--json", "--skip-git-repo-check"]
        if turn.mcp_endpoint:
            flags += [
                "-c", 'mcp_servers.comfyreel.url="%s"' % turn.mcp_endpoint,
                "-c", "mcp_servers.comfyreel.required=true",
                "-c", f"mcp_servers.comfyreel.tool_timeout_sec={_MCP_TOOL_TIMEOUT_SEC}",
            ]
        flags += self._mcp_lockdown_args()
        flags += ["-c", "features.shell_tool=false"]
        flags += ["-c", 'web_search="disabled"']
        flags += ["-c", 'approvals_reviewer="auto_review"']
        if turn.model:
            flags += ["-m", turn.model]

        temp_files: list[str] = []
        for i, att in enumerate(turn.attachments):
            data = att.get("data")
            if not data:
                continue
            path = self._write_attachment(
                home, data, str(att.get("media_type") or "image/jpeg"), i)
            if path:
                temp_files.append(path)
                flags += ["-i", path]

        argv = argv + ["exec"]
        if turn.resume_token:
            argv += ["--approve-for-me", "resume"]
        else:
            argv += ["--approve-for-me"]
        argv += flags + ["--"]
        if turn.resume_token:
            argv.append(turn.resume_token)
        argv.append(turn.user_text)
        return argv, temp_files

    async def send(self, turn: TurnRequest, emit: EmitFn,
                   handle: TurnHandle) -> TurnResult:
        home = self._resolve_home()
        argv, temp_files = self._build_argv(turn, home)
        try:
            return await run_cli_turn(
                argv,
                cwd=home,
                env=self.spawn_env(),
                emit=emit,
                handle=handle,
                parser=_CodexStreamParser(),
                exe_label="codex",
            )
        finally:
            for path in temp_files:
                with contextlib.suppress(OSError):
                    os.remove(path)
