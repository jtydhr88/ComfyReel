import json

from .. import chat_store, project_store
from ._context import BOT_CHAT_ID, PROJECT

TEXT_MAX = 300
SEARCH_MAX = 40
ACTIONS = ("list", "read", "search", "create", "open")


def _user() -> str:
    chat = chat_store.get_chat(BOT_CHAT_ID.get()) if BOT_CHAT_ID.get() else None
    return chat["user"] if chat else "default"


def _load(user: str, project_id: str) -> dict:
    raw = project_store.get_project(user, project_id)
    if raw is None:
        raise ValueError(f"no canvas {project_id!r}; call canvases list for ids")
    return json.loads(raw)


def _output(data: dict):
    outputs = data.get("outputs") if isinstance(data.get("outputs"), list) else []
    current = data.get("current")
    return outputs[current] if isinstance(current, int) and 0 <= current < len(outputs) else (outputs[0] if outputs else None)


def _node(n: dict) -> dict:
    data = n.get("data") if isinstance(n.get("data"), dict) else {}
    out = {"id": n.get("id"), "type": n.get("type"), "name": data.get("name") or ""}
    for key in ("prompt", "text"):
        if data.get(key):
            out[key] = str(data[key])[:TEXT_MAX]
    if _output(data):
        out["output"] = _output(data)
    return out


def _list(user: str, args: dict) -> dict:
    query = str(args.get("query") or "").strip().lower()
    here = PROJECT.get()
    return {"canvases": [{"id": p["id"], "name": p["name"], "updated": p["updated"], **({"current": True} if p["id"] == here else {})}
                         for p in project_store.list_projects(user, False) if not query or query in p["name"].lower()]}


def _read(user: str, args: dict) -> dict:
    project_id = str(args.get("id") or "")
    project = _load(user, project_id)
    nodes = [n for n in project.get("nodes") or [] if isinstance(n, dict)]
    return {"id": project_id, "name": project.get("name") or "", "nodes": [_node(n) for n in nodes],
            "links": [{"source": e.get("source"), "target": e.get("target")} for e in project.get("edges") or [] if isinstance(e, dict)],
            "note": "read-only: your tools edit only the canvas of this chat; outputs can be used as url in add_node"}


def _search(user: str, args: dict) -> dict:
    query = str(args.get("query") or "").strip().lower()
    if not query:
        raise ValueError("search needs a query")
    hits = []
    for entry in project_store.list_projects(user, False):
        project = _load(user, entry["id"])
        for n in project.get("nodes") or []:
            node = _node(n) if isinstance(n, dict) else None
            if node and query in " ".join(str(node.get(k) or "") for k in ("name", "prompt", "text")).lower():
                hits.append({"canvas": entry["id"], "canvas_name": entry["name"], **node})
    return {"nodes": hits[:SEARCH_MAX], "more": max(0, len(hits) - SEARCH_MAX)}


def _create(user: str, args: dict) -> dict:
    name = str(args.get("name") or "").strip()
    if not name:
        raise ValueError("create needs a name")
    entry = project_store.save_project(user, project_store.new_id(), {"name": name, "nodes": [], "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}}, 0)
    return {"id": entry["id"], "name": entry["name"],
            "note": "the canvas is empty; call canvases open to offer it to the user"}


def _open(user: str, args: dict) -> dict:
    project_id = str(args.get("id") or "")
    project = _load(user, project_id)
    return {"status": "offered", "id": project_id, "name": project.get("name") or "",
            "note": "the user sees a card to open that canvas; a chat there starts fresh, so end the turn after one short sentence"}


async def canvases(args: dict) -> dict:
    action = args.get("action")
    if action not in ACTIONS:
        raise ValueError(f"action must be one of {', '.join(ACTIONS)}")
    return {"list": _list, "read": _read, "search": _search, "create": _create, "open": _open}[action](_user(), args)


TOOLS: dict[str, dict] = {
    "canvases": {
        "description": (
            "The user's other canvases (projects). list: every canvas with id and name (query filters by name), "
            "the current one marked. read: the nodes (id, type, name, prompt, text, output URL) and links of a canvas, "
            "read-only. search: find nodes by name, prompt or text across all canvases. create: a new empty canvas "
            "named name. open: show the user a card to switch to canvas id. "
            "Your other tools edit only this chat's canvas; to reuse a result from another canvas, add_node with its "
            "output as url."),
        "inputSchema": {
            "type": "object",
            "properties": {"action": {"type": "string", "enum": list(ACTIONS)}, "id": {"type": "string"},
                           "name": {"type": "string"}, "query": {"type": "string"}},
            "required": ["action"],
            "additionalProperties": False,
        },
        "handler": canvases,
    },
}
