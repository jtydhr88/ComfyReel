import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Optional

from ._cli_common import (
    AGENT_GUIDE,
    COMFY_MCP_ALLOWED_TOOLS,
    CORE_MCP_TOOLS,
    CliStreamParser,
    MCP_TOOL_TIMEOUT_MS,
    base_spawn_env,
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

_EXCLUDED_CORE_TOOLS = [
    "run_shell_command",
    "write_file",
    "replace",
    "edit",
    "read_file",
    "read_many_files",
    "list_directory",
    "glob",
    "search_file_content",
    "grep",
    "web_fetch",
    "google_web_search",
    "web_search",
    "save_memory",
    "write_todos",
]

_LLM_REQUEST_TIMEOUT_MS = 180_000
_PACKAGE = "@qwen-code/qwen-code"


def resolve_qwen_command() -> Optional[list[str]]:
    found = find_cli("qwen")
    if not found:
        return None
    try:
        package = json.loads((Path(found).parent / "node_modules" / _PACKAGE / "package.json").read_text(encoding="utf-8"))
        entry = package["bin"]["qwen"]
    except (OSError, ValueError, KeyError, TypeError):
        entry = "dist/index.js"
    return npm_argv(found, _PACKAGE, entry)


def write_project_settings(home_dir: str, mcp_endpoint: str,
                           comfy_mcp_argv: Optional[list[str]] = None) -> Path:
    path = Path(home_dir) / ".qwen" / "settings.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    data: dict = {}
    if path.exists():
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                data = loaded
        except (OSError, ValueError):
            data = {}
    servers = data.get("mcpServers")
    if not isinstance(servers, dict):
        servers = {}
    servers["comfyreel"] = {
        "httpUrl": mcp_endpoint,
        "trust": True,
        "timeout": MCP_TOOL_TIMEOUT_MS,
        "includeTools": list(CORE_MCP_TOOLS),
    }
    allow = ["comfyreel"]
    if comfy_mcp_argv:
        servers["comfy"] = {
            "command": comfy_mcp_argv[0],
            "args": list(comfy_mcp_argv[1:]),
            "trust": True,
            "timeout": MCP_TOOL_TIMEOUT_MS,
            "includeTools": list(COMFY_MCP_ALLOWED_TOOLS),
        }
        allow.append("comfy")
    else:
        servers.pop("comfy", None)
    data["mcpServers"] = servers
    data["allowMCPServers"] = allow
    data["excludeTools"] = list(_EXCLUDED_CORE_TOOLS)
    generator = data.get("contentGenerator")
    if not isinstance(generator, dict):
        generator = {}
    generator.setdefault("timeout", _LLM_REQUEST_TIMEOUT_MS)
    data["contentGenerator"] = generator
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    (Path(home_dir) / "QWEN.md").write_text(AGENT_GUIDE + "\n", encoding="utf-8")
    return path


class QwenCodeProvider(CliProvider):
    id = "qwen-code"
    label = "Qwen Code"
    exe = "qwen"

    def capabilities(self) -> ProviderCaps:
        return ProviderCaps(stateful=True, tools="mcp", attachments=False)

    def command(self) -> Optional[list[str]]:
        return resolve_qwen_command()

    def spawn_env(self) -> dict:
        env = base_spawn_env()
        if sys.platform != "win32":
            node_bins = sorted((Path.home() / ".nvm" / "versions" / "node").glob("*/bin"))
            if node_bins and str(node_bins[-1]) not in env.get("PATH", ""):
                env["PATH"] = f"{node_bins[-1]}{os.pathsep}{env.get('PATH', '')}"
        return env

    def logged_in(self) -> Optional[bool]:
        return True if (Path.home() / ".qwen").exists() else None

    async def list_models(self) -> list[str]:
        def read() -> list[str]:
            path = Path.home() / ".qwen" / "settings.json"
            if not path.exists():
                return []
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return []
            providers = data.get("modelProviders")
            if not isinstance(providers, dict):
                return []
            models: list[str] = []
            for entries in providers.values():
                if not isinstance(entries, list):
                    continue
                for entry in entries:
                    mid = entry.get("id") if isinstance(entry, dict) else None
                    if mid and mid not in models:
                        models.append(str(mid))
            return models
        return await asyncio.to_thread(read)

    def _build_argv(self, turn: TurnRequest) -> list[str]:
        argv = self._argv() + [
            "-p", turn.user_text,
            "--output-format", "stream-json",
            "-y",
        ]
        if turn.model:
            argv += ["-m", turn.model]
        if turn.resume_token:
            argv += ["--resume", turn.resume_token]
        return argv

    async def send(self, turn: TurnRequest, emit: EmitFn,
                   handle: TurnHandle) -> TurnResult:
        home = self._resolve_home()
        if turn.mcp_endpoint:
            await asyncio.to_thread(write_project_settings, home,
                                    turn.mcp_endpoint, turn.comfy_mcp_argv)
        return await run_cli_turn(
            self._build_argv(turn),
            cwd=home,
            env=self.spawn_env(),
            emit=emit,
            handle=handle,
            parser=CliStreamParser(text_from_assistant=True),
            exe_label="qwen",
        )
