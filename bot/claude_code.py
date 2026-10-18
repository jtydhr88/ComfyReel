import json
import sys
from pathlib import Path
from typing import Optional

from ._cli_common import (
    AGENT_GUIDE,
    CliStreamParser,
    run_cli_turn,
)
from ._cli_provider import CliProvider, find_cli, npm_argv
from .providers import (
    EmitFn,
    ProviderCaps,
    TurnHandle,
    TurnRequest,
    TurnResult,
)

_PACKAGE = "@anthropic-ai/claude-code"


def build_stream_input(turn: TurnRequest) -> str:
    content: list[dict] = []
    for att in turn.attachments:
        data = att.get("data")
        if not data:
            continue
        content.append({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": att.get("media_type") or "image/jpeg",
                "data": data,
            },
        })
    content.append({"type": "text", "text": turn.user_text})
    envelope = {
        "type": "user",
        "message": {"role": "user", "content": content},
    }
    return json.dumps(envelope) + "\n"


def resolve_claude_command() -> Optional[list[str]]:
    found = find_cli("claude")
    if not found:
        return None
    path = Path(found)
    native = path.parent / "node_modules" / _PACKAGE / "bin" / "claude.exe"
    if sys.platform == "win32" and path.suffix.lower() != ".exe" and native.is_file():
        return [str(native)]
    return npm_argv(found, _PACKAGE, "cli.js")


class ClaudeCodeProvider(CliProvider):
    id = "claude-code"
    label = "Claude Code"
    exe = "claude"

    def capabilities(self) -> ProviderCaps:
        return ProviderCaps(stateful=True, tools="mcp", attachments=True, context_window=200_000)

    def command(self) -> Optional[list[str]]:
        return resolve_claude_command()

    def logged_in(self) -> Optional[bool]:
        return True if (Path.home() / ".claude" / ".credentials.json").exists() else None

    async def list_models(self) -> list[str]:
        return ["sonnet", "opus", "haiku"]

    _DISALLOWED_BUILTIN_TOOLS = (
        "Bash", "BashOutput", "KillShell", "Write", "Edit", "NotebookEdit",
        "Read", "Glob", "Grep", "WebFetch", "WebSearch", "Task", "Agent",
        "TodoWrite",
    )
    _WEB_TOOLS = ("WebSearch", "WebFetch")

    def _build_argv(self, turn: TurnRequest) -> list[str]:
        argv = self._argv()
        if turn.attachments:
            argv = argv + ["-p", "--input-format", "stream-json"]
        else:
            argv = argv + ["-p", turn.user_text]
        argv += [
            "--output-format", "stream-json",
            "--include-partial-messages",
            "--verbose",
            "--strict-mcp-config",
        ]
        if turn.model:
            argv += ["--model", turn.model]
        if turn.mcp_endpoint:
            argv += ["--append-system-prompt", AGENT_GUIDE]
            servers: dict = {"comfyreel": {"type": "http", "url": turn.mcp_endpoint}}
            if turn.comfy_mcp_argv:
                servers["comfy"] = {
                    "type": "stdio",
                    "command": turn.comfy_mcp_argv[0],
                    "args": list(turn.comfy_mcp_argv[1:]),
                }
            argv += ["--mcp-config", json.dumps({"mcpServers": servers})]
        web = self._WEB_TOOLS if turn.web_search else ()
        if turn.allowed_tools or web:
            argv += ["--allowedTools", ",".join([*turn.allowed_tools, *web])]
        argv += ["--disallowedTools", ",".join(t for t in self._DISALLOWED_BUILTIN_TOOLS if t not in web)]
        if turn.resume_token:
            argv += ["--resume", turn.resume_token]
        return argv

    async def send(self, turn: TurnRequest, emit: EmitFn,
                   handle: TurnHandle) -> TurnResult:
        return await run_cli_turn(
            self._build_argv(turn),
            cwd=self._resolve_home(),
            env=self.spawn_env(),
            emit=emit,
            handle=handle,
            parser=CliStreamParser(),
            stdin_payload=build_stream_input(turn) if turn.attachments else None,
            exe_label="claude",
        )
