import asyncio
import logging
import re
from typing import Any, Coroutine

from server import PromptServer

from ..bot._cli_common import resolve_comfy_mcp_argv
from ..bot.turns import TurnRunner, TurnState
from ..bot.turns import allowed_tools as _kit_allowed_tools
from . import chat_store
from .settings import SETTINGS_SPEC, get_setting

_log = logging.getLogger(__name__)

_TASKS: set[asyncio.Task] = set()


def spawn(coro: Coroutine[Any, Any, None], name: str) -> None:
    task = asyncio.create_task(coro, name=name)
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)


def broadcast(event: str, payload: dict) -> None:
    PromptServer.instance.send_sync("comfyreel-bot", {"event": event, **payload})


def mcp_endpoint(chat_id: str) -> str:
    return f"http://127.0.0.1:{PromptServer.instance.port}/api/comfyreel/mcp?bot_chat={chat_id}"


def _comfy_mcp_argv() -> list[str]:
    if not get_setting("bot-enable-comfy-mcp"):
        return []
    argv = resolve_comfy_mcp_argv(str(get_setting("bot-comfy-mcp-command") or ""))
    if not argv:
        _log.warning("[ComfyReel/bot] bot-enable-comfy-mcp is on but no "
                     "comfy-mcp executable was found — set "
                     "bot-comfy-mcp-command or install comfy-mcp on PATH")
    return argv


def allowed_tools(comfy_mcp_argv: list[str]) -> list[str]:
    return _kit_allowed_tools("comfyreel", comfy_mcp_argv)


def provider_model(provider_id: str) -> str:
    key = f"bot-model-{provider_id}"
    return str(get_setting(key) or "").strip() if key in SETTINGS_SPEC else ""


def blocks_text(blocks: list[dict]) -> str:
    parts = []
    for b in blocks:
        kind = b.get("type")
        if kind == "text":
            parts.append(str(b.get("text") or ""))
        elif kind in ("image", "video", "audio", "pdf", "model", "lottie"):
            parts.append(f"[attached {kind}: {b.get('url') or ''}]")
        elif kind == "notice" and b.get("text"):
            parts.append(f"[notice: {b.get('text')}]")
    return "\n".join(p for p in parts if p.strip()).strip()


_WRITE_TOOL_RE = re.compile(
    r"\b(add_node|update_node|connect|delete_nodes|group_nodes|run_nodes|"
    r"apply_tool|create_script|script_action|write_screenplay|edit_timeline|director_apply|director_code|extract_frames|add_subtitles|add_transition)\b")


def unverified_write_notice(blocks: list[dict]) -> dict | None:
    if any(b.get("type") == "tool_use" for b in blocks):
        return None
    text = "\n".join(str(b.get("text") or "") for b in blocks if b.get("type") == "text")
    if not _WRITE_TOOL_RE.search(text):
        return None
    return {"type": "notice", "level": "warn", "code": "turn_no_tool_calls",
            "text": "This turn made no tool calls, so nothing it describes was "
                    "actually done — the canvas is unchanged."}


RUNNER = TurnRunner(
    label="ComfyReel", mcp_name="comfyreel", store=chat_store, broadcast=broadcast, spawn=spawn,
    mcp_endpoint=mcp_endpoint, comfy_mcp_argv=_comfy_mcp_argv, provider_model=provider_model,
    replay_text=blocks_text, finish_notice=unverified_write_notice,
    summaries=True, web_search=lambda: bool(get_setting("bot-web-search")), timing=True, stop_grace=True,
    interim_text=True, error_codes=True, stopped_status=True, hold_queue_on_stop=True, long_run_approvals=True,
)
ACTIVE_TURNS = RUNNER.active
QUEUED = RUNNER.queued
_TurnState = TurnState
replay_history = RUNNER.replay_history
latest_summary = RUNNER.latest_summary
drain_queue = RUNNER.drain


def begin_turn(chat: dict, *, text: str, provider_text: str,
               attachments: list[dict], user_msg: dict, client_id: str, subagents: bool = False) -> dict:
    return RUNNER.begin(chat, text=text, provider_text=provider_text, attachments=attachments,
                        user_msg=user_msg, client_id=client_id, subagents=subagents)
