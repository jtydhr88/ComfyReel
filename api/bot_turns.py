import asyncio
import logging
import re
import time
from typing import Any, Coroutine, Optional

from server import PromptServer

from ..bot import BotEvent, TurnHandle, TurnRequest, get_provider
from ..bot._cli_common import COMFY_MCP_ALLOWED_TOOLS, resolve_comfy_mcp_argv
from . import bot_asks, chat_store
from .settings import SETTINGS_SPEC, get_setting

_log = logging.getLogger(__name__)

_ALLOWED_TOOLS = ["mcp__comfyreel__*"]
_PERSIST_INTERVAL_S = 3.0
_TITLE_MAX = 48


class _TurnState:
    def __init__(self, handle: TurnHandle, chat_id: str, message_id: str, client_id: str) -> None:
        self.handle = handle
        self.chat_id = chat_id
        self.message_id = message_id
        self.client_id = client_id
        self.blocks: list[dict] = []
        self.last_persist = 0.0
        self.tool_started: dict[str, float] = {}
        self.children: list[TurnHandle] = []


ACTIVE_TURNS: dict[str, _TurnState] = {}

QUEUED: dict[str, list[dict]] = {}

_TASKS: set[asyncio.Task] = set()


def spawn(coro: Coroutine[Any, Any, None], name: str) -> None:
    task = asyncio.create_task(coro, name=name)
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)


def broadcast(event: str, payload: dict) -> None:
    PromptServer.instance.send_sync("comfyreel-bot", {"event": event, **payload})


def mcp_endpoint(chat_id: str) -> str:
    return f"http://127.0.0.1:{PromptServer.instance.port}/comfyreel/mcp?bot_chat={chat_id}"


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
    tools = list(_ALLOWED_TOOLS)
    if comfy_mcp_argv:
        tools += [f"mcp__comfy__{t}" for t in COMFY_MCP_ALLOWED_TOOLS]
    return tools


def provider_model(provider_id: str) -> str:
    key = f"bot-model-{provider_id}"
    return str(get_setting(key) or "").strip() if key in SETTINGS_SPEC else ""


def blocks_text(blocks: list[dict]) -> str:
    parts = []
    for b in blocks:
        kind = b.get("type")
        if kind == "text":
            parts.append(str(b.get("text") or ""))
        elif kind in ("image", "video", "audio", "pdf"):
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
    return {"type": "notice", "level": "warn",
            "text": "This turn made no tool calls, so nothing it describes was "
                    "actually done — the canvas is unchanged."}


SUMMARY_PREFIX = "[Summary of the earlier conversation, compressed to save context]\n"


def summary_of(row: dict) -> str:
    return next((str(b.get("text") or "") for b in row["blocks"] if b.get("type") == "compact" and b.get("status") == "done"), "")


def latest_summary(chat_id: str) -> str:
    return next((s for s in map(summary_of, reversed(chat_store.list_messages(chat_id))) if s), "")


def replay_history(chat_id: str, current_message_id: str) -> list[dict]:
    rows = chat_store.list_messages(chat_id)
    current = next((r for r in rows if r["id"] == current_message_id), None)
    skip = {current_message_id}
    if current and current.get("parent_id"):
        skip.add(current["parent_id"])
    history = []
    for row in rows:
        if summary := summary_of(row):
            history = [{"role": "user", "text": SUMMARY_PREFIX + summary}]
            continue
        if row["id"] in skip or row["role"] not in ("user", "assistant"):
            continue
        text = blocks_text(row["blocks"])
        if text:
            history.append({"role": row["role"], "text": text})
    return history


def _derive_title(text: str) -> str:
    line = " ".join(text.split())
    return line[:_TITLE_MAX]


def _apply_event(state: _TurnState, ev: BotEvent) -> Optional[dict]:
    if ev.t == "delta":
        if state.blocks and state.blocks[-1].get("type") == "text":
            state.blocks[-1]["text"] += ev.text
        else:
            state.blocks.append({"type": "text", "text": ev.text})
        return {"event": "turn_delta", "text": ev.text}
    if ev.t == "tool_use":
        block = {"type": "tool_use", "name": ev.name, "input": ev.input or {}}
        payload = {"event": "turn_tool_use", "name": ev.name,
                   "input": ev.input or {}}
        if ev.id:
            block["id"] = payload["id"] = ev.id
            state.tool_started[ev.id] = time.monotonic()
        state.blocks.append(block)
        return payload
    if ev.t == "tool_result":
        tool_status = "error" if ev.is_error else "success"
        block = {"type": "tool_result", "name": ev.name, "text": ev.text,
                 "status": tool_status}
        payload = {"event": "turn_tool_result", "name": ev.name,
                   "text": ev.text, "status": tool_status}
        if ev.id:
            block["id"] = payload["id"] = ev.id
            started = state.tool_started.pop(ev.id, None)
            if started is not None:
                duration_ms = int((time.monotonic() - started) * 1000)
                block["duration_ms"] = payload["duration_ms"] = duration_ms
        state.blocks.append(block)
        return payload
    return None


async def _run_turn(chat: dict, text: str, state: _TurnState, *,
                    provider_text: str | None = None,
                    attachments: list[dict] | None = None) -> None:
    chat_id = chat["id"]
    provider = get_provider(chat["provider"])
    await asyncio.sleep(0.1)

    async def emit(ev: BotEvent) -> None:
        if ev.t == "session":
            if not ev.id:
                return
            if chat_store.update_message(chat_id, state.message_id, resume_token_after=ev.id) is None:
                raise RuntimeError("bot message no longer exists")
            if chat_store.update_chat(chat_id, resume_token=ev.id) is None:
                raise RuntimeError("bot chat no longer exists")
            return
        payload = _apply_event(state, ev)
        if payload is None:
            return
        payload.update({"chat_id": chat_id, "message_id": state.message_id})
        broadcast(payload.pop("event"), payload)
        now = time.monotonic()
        if ev.t in ("tool_use", "tool_result") or now - state.last_persist > _PERSIST_INTERVAL_S:
            state.last_persist = now
            chat_store.update_message(chat_id, state.message_id, blocks=state.blocks)

    comfy_mcp_argv = _comfy_mcp_argv()
    try:
        stateful = provider.capabilities().stateful
        history = None if stateful else replay_history(chat_id, state.message_id)
        summary = latest_summary(chat_id) if stateful and not chat.get("resume_token") else ""
        if summary:
            provider_text = f"{SUMMARY_PREFIX}{summary}\n\n{provider_text if provider_text is not None else text}"
        result = await provider.send(
            TurnRequest(
                chat_id=chat_id,
                user_text=provider_text if provider_text is not None else text,
                resume_token=chat.get("resume_token"),
                history=history,
                mcp_endpoint=mcp_endpoint(chat_id),
                allowed_tools=allowed_tools(comfy_mcp_argv),
                attachments=attachments or [],
                model=provider_model(chat["provider"]),
                comfy_mcp_argv=comfy_mcp_argv,
                web_search=bool(get_setting("bot-web-search")),
            ),
            emit,
            state.handle,
        )
    except Exception as e:
        _log.exception("[ComfyReel/bot] turn failed for chat %s", chat_id)
        result = None
        error = str(e) or type(e).__name__
        status = "error"
    else:
        error = result.error
        status = "aborted" if result.aborted else ("error" if error else "done")

    ACTIVE_TURNS.pop(chat_id, None)
    bot_asks.cancel_chat_asks(chat_id)
    token = result.resume_token if result else None
    usage = result.usage if result else None
    if error:
        state.blocks.append({"type": "notice", "level": "error", "text": error})
    elif status == "done":
        notice = unverified_write_notice(state.blocks)
        if notice:
            state.blocks.append(notice)
    chat_store.update_message(chat_id, state.message_id, blocks=state.blocks, status=status,
                              resume_token_after=token, usage=usage)
    updates: dict = {"resume_token": token} if token else {}
    if not (chat.get("title") or "").strip():
        updates["title"] = _derive_title(text)
    if updates:
        chat_store.update_chat(chat_id, **updates)
    broadcast("turn_done", {
        "chat_id": chat_id,
        "message_id": state.message_id,
        "status": status,
        "error": error,
        "title": updates.get("title"),
        "usage": usage,
    })
    drain_queue(chat_id)


def begin_turn(chat: dict, *, text: str, provider_text: str,
               attachments: list[dict], user_msg: dict, client_id: str) -> dict:
    assistant_msg = chat_store.create_message(
        chat_id=chat["id"], role="assistant", blocks=[], status="streaming",
        parent_id=user_msg["id"],
    )
    state = _TurnState(TurnHandle(), chat["id"], assistant_msg["id"], client_id)
    ACTIVE_TURNS[chat["id"]] = state
    broadcast("turn_start", {
        "chat_id": chat["id"],
        "user_message": user_msg,
        "assistant_message": assistant_msg,
    })
    spawn(
        _run_turn(chat, text, state, provider_text=provider_text,
                  attachments=attachments),
        name=f"comfyreel-bot-{chat['id'][:8]}",
    )
    return assistant_msg


def drain_queue(chat_id: str) -> None:
    queue = QUEUED.get(chat_id)
    if not queue:
        QUEUED.pop(chat_id, None)
        return
    item = queue.pop(0)
    if not queue:
        QUEUED.pop(chat_id, None)
    chat = chat_store.get_chat(chat_id)
    if chat is None:
        return
    user_msg = chat_store.update_message(chat_id, item["user_msg"]["id"], status="done")
    begin_turn(chat, text=item["text"],
               provider_text=item["provider_text"],
               attachments=item["attachments"],
               user_msg=user_msg or item["user_msg"],
               client_id=item["client_id"])
