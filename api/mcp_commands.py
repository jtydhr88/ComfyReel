import asyncio
import itertools
import uuid

from aiohttp import web
from server import PromptServer

from ._common import json_body, routes

COMMAND_EVENT = "comfyreel-mcp-command"
CHANGED_EVENT = "comfyreel-canvas-changed"
DEFAULT_TIMEOUT_S = 20.0

_pending: dict[str, tuple[asyncio.Future, str, str]] = {}
_clients: dict[str, tuple[str, int]] = {}
_ticks = itertools.count()


def note_client(client_id: str, project: str) -> None:
    live = PromptServer.instance.sockets
    for gone in [c for c in _clients if c not in live]:
        del _clients[gone]
    if client_id:
        _clients[client_id] = (project, next(_ticks))


def owner(project: str, preferred: str = "") -> str | None:
    live = PromptServer.instance.sockets
    seen = {cid: at for cid, (p, at) in _clients.items() if cid in live and (not project or p == project)}
    if preferred in seen:
        return preferred
    return max(seen, key=seen.get) if seen else None


async def submit_command(action: str, payload: dict, project: str,
                         timeout: float = DEFAULT_TIMEOUT_S, client: str = "") -> dict:
    sid = owner(project, client)
    if sid is None:
        raise ValueError(f"no ComfyReel page has the project {project or '(any)'} open — "
                         f"open it in a browser tab and try again")
    command_id = uuid.uuid4().hex
    future: asyncio.Future = asyncio.get_running_loop().create_future()
    _pending[command_id] = (future, _clients[sid][0], sid)
    try:
        PromptServer.instance.send_sync(COMMAND_EVENT, {"id": command_id, "action": action, "project": project, "args": payload}, sid)
        return await asyncio.wait_for(future, timeout)
    except asyncio.TimeoutError:
        raise ValueError(
            f"no ComfyReel page answered the {action!r} command within {timeout:.0f}s — "
            f"the project {project or '(any)'} must stay open in a browser tab")
    finally:
        _pending.pop(command_id, None)


@routes.post("/comfyreel/mcp_client")
async def post_client(request: web.Request) -> web.Response:
    body = await json_body(request)
    note_client(str(body.get("client_id") or ""), str(body.get("project") or ""))
    return web.json_response({"ok": True})


@routes.post("/comfyreel/mcp_command_result")
async def post_command_result(request: web.Request) -> web.Response:
    body = await json_body(request)
    future, project, sid = _pending.get(str(body.get("command_id") or ""), (None, "", ""))
    if future is None or future.done():
        return web.json_response({"ok": False, "reason": "unknown or expired command"})
    if body.get("changed"):
        PromptServer.instance.send_sync(CHANGED_EVENT, {"project": project, "client_id": sid})
    if body.get("ok"):
        result = body.get("result")
        future.set_result(result if isinstance(result, dict) else {"result": result})
    else:
        future.set_exception(ValueError(str(body.get("error") or "command failed in the ComfyReel page")))
    return web.json_response({"ok": True})
