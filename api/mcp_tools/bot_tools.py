import asyncio

from ...bot import bot_asks
from .. import chat_store
from ..bot_turns import ACTIVE_TURNS, broadcast
from ._context import BOT_CHAT_ID


def bot_turn_state():
    chat_id = BOT_CHAT_ID.get()
    if not chat_id:
        return "", None
    return chat_id, ACTIVE_TURNS.get(chat_id)


def settle_ask(chat_id: str, state, block: dict, outcome: dict) -> None:
    block.update(outcome)
    chat_store.update_message(chat_id, state.message_id, blocks=state.blocks)
    broadcast("turn_ask_resolved", {
        "chat_id": chat_id, "message_id": state.message_id,
        "ask_id": block["ask_id"], **outcome,
    })


async def await_ask(chat_id: str, state, spec: dict, timeout: float, keep_open: bool = False) -> dict:
    ask = bot_asks.create_ask(chat_id, state.message_id, spec)
    block = {"type": "ask", "ask_id": ask.id, "status": "pending", **spec}
    state.blocks.append(block)
    chat_store.update_message(chat_id, state.message_id, blocks=state.blocks)
    broadcast("turn_ask", {
        "chat_id": chat_id, "message_id": state.message_id,
        "ask_id": ask.id, **spec,
    })
    try:
        outcome = await asyncio.wait_for(asyncio.shield(ask.future), timeout=timeout)
    except asyncio.TimeoutError:
        if keep_open:
            bot_asks.abandon_ask(ask.id)
            ask.future.add_done_callback(lambda done: settle_ask(chat_id, state, block, done.result()))
            return {"status": "pending", "ask_id": ask.id}
        bot_asks.resolve_ask(ask.id, "expired")
        outcome = {"status": "expired"}
    except asyncio.CancelledError:
        bot_asks.resolve_ask(ask.id, "cancelled")
        settle_ask(chat_id, state, block, {"status": "cancelled"})
        raise

    settle_ask(chat_id, state, block, outcome)
    return outcome


async def show_approval(spec: dict) -> dict:
    chat_id, state = bot_turn_state()
    if state is None:
        return {"status": "cancelled"}
    return await await_ask(chat_id, state, spec, bot_asks.ASK_TIMEOUT_S, keep_open=True)


async def ask_user(args: dict) -> dict:
    chat_id, state = bot_turn_state()
    if not chat_id:
        raise ValueError("ask_user is only available inside ComfyReel Agent chats")
    if state is None:
        raise ValueError("no active Agent turn for this chat")
    spec = bot_asks.validate_spec(args, multi=True)
    outcome = await await_ask(chat_id, state, spec, bot_asks.ASK_TIMEOUT_S)
    if outcome["status"] != "answered":
        return {"status": outcome["status"],
                "note": "the user did not answer; proceed conservatively or "
                        "end the turn"}
    if "questions" in spec:
        return {"status": "answered", "answers": outcome["answers"]}
    return {"status": "answered",
            "selected": outcome.get("selected") or [],
            "other_text": outcome.get("other_text") or ""}


async def maybe_ask_run_approval(action: str, detail: str) -> dict | None:
    chat_id, state = bot_turn_state()
    if not chat_id or state is None:
        return None
    chat = chat_store.get_chat(chat_id)
    if not chat or chat.get("run_mode") != "ask":
        return None
    outcome = await await_ask(chat_id, state, {
        "prompt": f"{action}: {detail}" if detail else action,
        "action": action,
        "detail": detail,
        "options": [{"id": "run"}, {"id": "always"}, {"id": "cancel"}],
        "min_selections": 1,
        "max_selections": 1,
        "allow_other": False,
        "kind": bot_asks.RUN_APPROVAL_KIND,
    }, bot_asks.run_approval_wait_s())
    selected = outcome.get("selected") or []
    if outcome["status"] == "answered" and "always" in selected:
        chat_store.update_chat(chat_id, run_mode="auto")
        return None
    if outcome["status"] == "answered" and "run" in selected:
        return None
    if outcome["status"] == "answered":
        return {"cancelled": True, "status": "declined",
                "note": "the user declined this run; do not retry it without "
                        "new instructions"}
    return {"cancelled": True, "status": outcome["status"],
            "note": f"the run approval was {outcome['status']} before the user "
                    "answered — nothing ran; ask the user whether to run it"}


_OPTIONS_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "id": {"type": "string"},
            "label": {"type": "string"},
            "description": {"type": "string"},
        },
        "required": ["id", "label"],
        "additionalProperties": False,
    },
}

ASK_USER_SCHEMA = {
    "type": "object",
    "properties": {
        "prompt": {"type": "string"},
        "options": _OPTIONS_SCHEMA,
        "min_selections": {"type": "integer"},
        "max_selections": {"type": "integer"},
        "allow_other": {"type": "boolean"},
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "prompt": {"type": "string"},
                    "options": _OPTIONS_SCHEMA,
                    "max_selections": {"type": "integer"},
                    "allow_other": {"type": "boolean"},
                    "required": {"type": "boolean"},
                },
                "required": ["prompt"],
                "additionalProperties": False,
            },
        },
    },
    "additionalProperties": False,
}

TOOLS: dict[str, dict] = {
    "ask_user": {
        "description": (
            "Pause and ask the user in the chat panel; blocks until they answer (or a few minutes pass). "
            "Use when a decision genuinely belongs to the user: creative direction, destructive actions, long generations. "
            "One question: prompt + options; set min/max_selections for multi-select and allow_other to accept free text "
            "(no options + allow_other = a free-text question). "
            "Several related questions at once: pass questions[] instead (each {id, prompt, options, max_selections, "
            "allow_other, required}) and an optional prompt as the reason; the user pages through them in one card. "
            "Returns {status, selected, other_text} or, for questions[], {status, answers: {id: {selected, "
            "other_text}}} — status cancelled/expired means no answer, don't retry immediately."
        ),
        "inputSchema": ASK_USER_SCHEMA,
        "handler": ask_user,
    },
}
