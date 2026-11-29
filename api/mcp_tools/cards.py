from ...bot import bot_asks
from .. import chat_store
from .bot_tools import await_ask, bot_turn_state

EPISODE_KIND = "episode"
PROMPTS_MAX = 30


def _suggestions(raw) -> list[dict]:
    items = raw if isinstance(raw, list) else []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        node, prompt = str(item.get("id") or "").strip(), str(item.get("prompt") or "").strip()
        if node and prompt:
            out.append({"id": node, "prompt": prompt, "note": str(item.get("note") or "")})
    return out


async def suggest_prompts(args: dict) -> dict:
    items = _suggestions(args.get("items"))
    if not items:
        raise ValueError("items needs at least one {id, prompt}")
    if len(items) > PROMPTS_MAX:
        raise ValueError(f"at most {PROMPTS_MAX} suggestions per card")
    return {"status": "shown", "count": len(items),
            "note": "the user applies or reverts them from the card; do not change these prompts yourself, "
                    "end the turn with one short sentence"}


def _writes_on(chat_id: str) -> bool:
    return any(b.get("type") == "ask" and b.get("kind") == EPISODE_KIND and "all" in (b.get("selected") or [])
               for m in chat_store.list_messages(chat_id) for b in m["blocks"] if isinstance(b, dict))


async def episode_check(args: dict) -> dict:
    episode, total = int(args.get("episode") or 0), int(args.get("total") or 0)
    if episode < 1 or total <= episode:
        raise ValueError("episode must be 1 or more and lower than total")
    chat_id, state = bot_turn_state()
    if not chat_id or state is None or _writes_on(chat_id):
        return {"status": "continue", "note": "write the next episode"}
    outcome = await await_ask(chat_id, state, {
        "prompt": str(args.get("title") or f"Episode {episode}"),
        "detail": str(args.get("summary") or ""),
        "episode": episode, "total": total, "kind": EPISODE_KIND,
        "options": [{"id": "continue", "label": "continue"}, {"id": "all", "label": "all"}, {"id": "stop", "label": "stop"}],
        "min_selections": 1, "max_selections": 1, "allow_other": True,
    }, bot_asks.ASK_TIMEOUT_S)
    selected = outcome.get("selected") or []
    notes = outcome.get("other_text") or ""
    if outcome["status"] != "answered" or "stop" in selected:
        return {"status": "stop", "note": "stop writing episodes now; end the turn with a one-line summary of where the screenplay stands"}
    out = {"status": "continue", "note": "write the next episode"
           + (" and every later one without calling episode_check again" if "all" in selected else "")}
    if notes:
        out["notes"] = notes
    return out


TOOLS: dict[str, dict] = {
    "suggest_prompts": {
        "description": (
            "Propose better prompts for canvas nodes as a card in the chat; the user applies them one by one or all "
            "at once, and can revert. Use it when the user asks to improve, rewrite or unify prompts. "
            "items: {id: node id, prompt: the full new prompt, note: one short line on what changed}. "
            "Read the nodes with get_canvas first; keep each node's subject and references."),
        "inputSchema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "items": {"type": "array", "items": {
                    "type": "object",
                    "properties": {"id": {"type": "string"}, "prompt": {"type": "string"}, "note": {"type": "string"}},
                    "required": ["id", "prompt"], "additionalProperties": False}},
            },
            "required": ["items"],
            "additionalProperties": False,
        },
        "handler": suggest_prompts,
    },
    "episode_check": {
        "description": (
            "Pause after finishing an episode of a multi-episode screenplay and let the user decide: a card shows "
            "the episode and its summary with continue, write the rest without asking, or stop. "
            "Call it after each written episode except the last; follow the answer: status continue (with the "
            "user's notes for the next episode when given) or stop."),
        "inputSchema": {
            "type": "object",
            "properties": {"episode": {"type": "integer", "description": "the episode just written, from 1"},
                           "total": {"type": "integer", "description": "episodes planned in the screenplay"},
                           "title": {"type": "string", "description": "the episode title"},
                           "summary": {"type": "string", "description": "two or three lines on what happened in it"}},
            "required": ["episode", "total"],
            "additionalProperties": False,
        },
        "handler": episode_check,
    },
}
