import logging

from ..bot import BotEvent, TurnHandle, TurnRequest, get_provider
from . import chat_store
from .bot_turns import ACTIVE_TURNS, _TurnState, broadcast, drain_queue, provider_model, replay_history, spawn

_log = logging.getLogger(__name__)

PROMPT = (
    "Compress our conversation so far into a summary that a fresh session can continue from: the user's goals "
    "and preferences, decisions made, canvas node ids and what each holds, workspace files, open tasks and next "
    "steps. Reply with the summary only, in the user's language, and do not call any tools.")


def begin_compact(chat: dict) -> dict:
    message = chat_store.create_message(chat_id=chat["id"], role="assistant",
                                        blocks=[{"type": "compact", "status": "running"}], status="streaming")
    state = _TurnState(TurnHandle(), chat["id"], message["id"], "")
    ACTIVE_TURNS[chat["id"]] = state
    broadcast("compact_start", {"chat_id": chat["id"], "message": message})
    spawn(_compact(chat, state), name=f"comfyreel-compact-{chat['id'][:8]}")
    return message


async def _compact(chat: dict, state: _TurnState) -> None:
    provider = get_provider(chat["provider"])
    parts: list[str] = []

    async def emit(ev: BotEvent) -> None:
        if ev.t == "delta":
            parts.append(ev.text)

    try:
        history = None if provider.capabilities().stateful else replay_history(chat["id"], state.message_id)
        result = await provider.send(TurnRequest(
            chat_id=chat["id"], user_text=PROMPT, resume_token=chat.get("resume_token"), history=history,
            model=provider_model(chat["provider"])), emit, state.handle)
        error = result.error or ("stopped" if result.aborted else "")
    except Exception as e:
        _log.exception("[ComfyReel/bot] compaction failed for chat %s", chat["id"])
        error = str(e) or type(e).__name__
    summary = "".join(parts).strip()
    if not error and not summary:
        error = "the agent returned an empty summary"
    ACTIVE_TURNS.pop(chat["id"], None)
    block = {"type": "compact", "status": "error", "text": error} if error else {"type": "compact", "status": "done", "text": summary}
    chat_store.update_message(chat["id"], state.message_id, blocks=[block], status="error" if error else "done")
    if not error:
        chat_store.update_chat(chat["id"], resume_token="")
    broadcast("turn_done", {"chat_id": chat["id"], "message_id": state.message_id,
                            "status": "error" if error else "done", "error": error, "title": None, "usage": None})
    drain_queue(chat["id"])
