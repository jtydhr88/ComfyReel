import json

from ...bot import bot_asks
from .. import chat_store
from .bot_tools import await_ask, bot_turn_state

REVIEW_KIND = "gen_review"
ALWAYS = "always"


def _edited(other_text: str) -> list[str]:
    try:
        data = json.loads(other_text or "{}")
    except ValueError:
        return []
    edited = data.get("edited") if isinstance(data, dict) else None
    return [str(i) for i in edited] if isinstance(edited, list) else []


async def review_generation(ids: list[str]) -> tuple[list[str], dict | None]:
    chat_id, state = bot_turn_state()
    if not chat_id or state is None or not ids:
        return ids, None
    chat = chat_store.get_chat(chat_id)
    if not chat or chat.get("run_mode") != "ask":
        return ids, None
    outcome = await await_ask(chat_id, state, {
        "prompt": "generate",
        "kind": REVIEW_KIND,
        "options": [*({"id": i, "label": i} for i in ids), {"id": ALWAYS, "label": ALWAYS}],
        "min_selections": 0,
        "max_selections": len(ids) + 1,
        "allow_other": True,
    }, bot_asks.ASK_TIMEOUT_S)
    if outcome["status"] != "answered":
        return [], {"cancelled": True, "status": outcome["status"],
                    "note": f"the review was {outcome['status']} before the user answered; nothing ran"}
    selected = outcome.get("selected") or []
    if ALWAYS in selected:
        chat_store.update_chat(chat_id, run_mode="auto")
    approved = [i for i in ids if i in selected]
    report = {"rejected": [i for i in ids if i not in approved], "edited": [i for i in _edited(outcome.get("other_text", "")) if i in ids]}
    if not approved:
        return [], {"cancelled": True, "status": "declined", **report,
                    "note": "the user rejected every proposed generation; do not retry them without new instructions"}
    return approved, report
