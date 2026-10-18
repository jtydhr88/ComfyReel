import asyncio

from ...bot import BotEvent, TurnHandle, TurnRequest, get_provider
from .. import bot_asks, chat_store
from ..bot_turns import allowed_tools, mcp_endpoint, provider_model
from .bot_tools import await_ask, bot_turn_state

STEP_STATUS = ("pending", "running", "done", "skipped")
SUBAGENT_MAX = 4
REPLY_MAX = 800
SUBAGENT_GUIDE = (
    "You are a sub-agent of the ComfyReel director, working on the same canvas with the same comfyreel tools. "
    "Do only the task below, then reply with a short report of what you did, "
    "with the node ids you created or changed. "
    "Do not call ask_user, plan, handoff or run_subagents.\n\nTask: ")


def _steps(raw) -> list[dict]:
    items = [s for s in raw if isinstance(s, dict) and str(s.get("title") or "").strip()] if isinstance(raw, list) else []
    return [{"title": str(s["title"]).strip(), "detail": str(s.get("detail") or ""),
             "status": s.get("status") if s.get("status") in STEP_STATUS else "pending"} for s in items]


async def plan(args: dict) -> dict:
    steps = _steps(args.get("steps"))
    if not steps:
        raise ValueError("steps needs at least one step with a title")
    chat_id, state = bot_turn_state()
    if not args.get("confirm") or state is None:
        return {"status": "shown", "steps": len(steps)}
    outcome = await await_ask(chat_id, state, {
        "prompt": str(args.get("title") or "plan"),
        "options": [{"id": "run", "label": "run"}, {"id": "cancel", "label": "cancel"}],
        "min_selections": 1, "max_selections": 1, "allow_other": True, "kind": "plan",
    }, bot_asks.ASK_TIMEOUT_S)
    selected = outcome.get("selected") or []
    if outcome["status"] == "answered" and "run" in selected:
        return {"status": "approved", "note": "carry out the plan; call plan again with updated step statuses as you go"}
    if outcome["status"] == "answered":
        return {"status": "revise" if outcome.get("other_text") else "declined", "feedback": outcome.get("other_text") or "",
                "note": "do not carry out this plan; revise it from the feedback or ask what to change"}
    return {"status": outcome["status"], "note": "the user did not answer; do not carry out the plan"}


async def _subagent(chat: dict, state, index: int, task: dict) -> dict:
    provider = get_provider(chat["provider"])
    handle = TurnHandle()
    state.children.append(handle)
    reply: list[str] = []
    tools: list[str] = []

    async def emit(ev: BotEvent) -> None:
        if ev.t == "delta":
            reply.append(ev.text)
        elif ev.t == "tool_use":
            tools.append(ev.name.rpartition("__")[2])

    try:
        result = await provider.send(TurnRequest(
            chat_id=f"{chat['id']}-sub{index}", user_text=SUBAGENT_GUIDE + task["task"], history=[],
            mcp_endpoint=mcp_endpoint(chat["id"]), allowed_tools=allowed_tools([]),
            model=provider_model(chat["provider"])), emit, handle)
    finally:
        state.children.remove(handle)
    status = "stopped" if result.aborted else "error" if result.error else "done"
    out = {"name": task["name"], "status": status, "reply": "".join(reply).strip()[:REPLY_MAX], "tools": tools}
    if result.error:
        out["error"] = result.error
    return out


async def run_subagents(args: dict) -> dict:
    chat_id, state = bot_turn_state()
    if state is None:
        raise ValueError("run_subagents is only available inside a ComfyReel Agent turn")
    if state.children:
        raise ValueError("sub-agents cannot start more sub-agents")
    raw = args.get("agents") if isinstance(args.get("agents"), list) else []
    tasks = [{"name": str(a.get("name") or ""), "task": str(a.get("task") or "").strip()}
             for a in raw if isinstance(a, dict) and str(a.get("task") or "").strip()]
    if not 1 <= len(tasks) <= SUBAGENT_MAX:
        raise ValueError(f"agents must list 1 to {SUBAGENT_MAX} tasks")
    chat = chat_store.get_chat(chat_id)
    return {"agents": await asyncio.gather(*(_subagent(chat, state, i, t) for i, t in enumerate(tasks)))}


HANDOFF_MODES = ("omni", "original", "adapt", "directing")


async def handoff(args: dict) -> dict:
    if args.get("mode") not in HANDOFF_MODES:
        raise ValueError(f"mode must be one of {', '.join(HANDOFF_MODES)}")
    if not str(args.get("request") or "").strip():
        raise ValueError("request is required")
    return {"status": "offered",
            "note": "the user now sees a card to continue this request in a new chat in that mode; "
                    "end your turn with one short sentence and do not do the work here"}


_STEP = {
    "type": "object",
    "properties": {"title": {"type": "string"}, "detail": {"type": "string"},
                   "status": {"type": "string", "enum": list(STEP_STATUS)}},
    "required": ["title"],
    "additionalProperties": False,
}

TOOLS: dict[str, dict] = {
    "plan": {
        "description": (
            "Show the user an execution plan as a card: title and ordered steps, "
            "each with a short detail and a status (pending, running, done, skipped). "
            "Call it again with the same steps and updated statuses as you work, so the card shows progress. "
            "confirm=true pauses until the user approves the plan; "
            "it returns approved, or declined/revise with their feedback. "
            "Use it for multi-step work such as a short film or a batch of generations."),
        "inputSchema": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "steps": {"type": "array", "items": _STEP},
                           "confirm": {"type": "boolean"}},
            "required": ["title", "steps"],
            "additionalProperties": False,
        },
        "handler": plan,
    },
    "run_subagents": {
        "description": (
            f"Hand independent parts of the work to up to {SUBAGENT_MAX} sub-agents that run in parallel, each a "
            "fresh session of the same agent with the same canvas tools: for example one sub-agent per character "
            "sheet or per scene. Each task must be self-contained (node ids, prompts, what to deliver), because a "
            "sub-agent does not see this chat. Blocks until all finish and returns each one's status, report and "
            "the tools it used; check their results with get_canvas or view_nodes."),
        "inputSchema": {
            "type": "object",
            "properties": {"agents": {"type": "array", "items": {
                "type": "object",
                "properties": {"name": {"type": "string"}, "task": {"type": "string"}},
                "required": ["task"],
                "additionalProperties": False,
            }}},
            "required": ["agents"],
            "additionalProperties": False,
        },
        "handler": run_subagents,
    },
    "handoff": {
        "description": (
            "Offer to continue a request in another creation mode, in a new chat: original (write an original screenplay), "
            "adapt (adapt a story or novel into a screenplay), directing (shot language, "
            "camera and storyboard prompts for existing shots) or omni (all-round creation of images, videos and edits). "
            "Use it when the request clearly belongs to a different mode than this chat's. "
            "request is the full request to send there, self-contained, in the user's language; "
            "reason says in one line why that mode fits."),
        "inputSchema": {
            "type": "object",
            "properties": {"mode": {"type": "string", "enum": list(HANDOFF_MODES)}, "request": {"type": "string"},
                           "reason": {"type": "string"}},
            "required": ["mode", "request"],
            "additionalProperties": False,
        },
        "handler": handoff,
    },
}
