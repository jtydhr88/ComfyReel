import asyncio
import itertools

from aiohttp import web
from server import PromptServer

from ..bot.command_relay import CommandRelay
from ._common import json_body, routes

COMMAND_EVENT = "comfyreel-mcp-command"
CHANGED_EVENT = "comfyreel-canvas-changed"
DEFAULT_TIMEOUT_S = 20.0
# how often a command in flight checks that its page is still open
PAGE_POLL_S = 2.0


class PageGone(ValueError):
    """The page running a command closed before it answered."""

RELAY = CommandRelay(COMMAND_EVENT, lambda event, data, sid: PromptServer.instance.send_sync(event, data, sid),
                     changed_event=CHANGED_EVENT)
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
                         timeout: float = DEFAULT_TIMEOUT_S, client: str = "", chat: str = "") -> dict:
    """`chat`: the agent chat whose turn sends the command; the page cancels that turn's jobs when the turn is stopped."""
    sid = owner(project, client)
    if sid is None:
        raise ValueError(f"no ComfyReel page has the project {project or '(any)'} open — "
                         f"open it in a browser tab and try again")
    task = asyncio.ensure_future(RELAY.submit({"action": action, "project": project, "args": payload, "chat": chat},
                                              sid=sid, timeout=timeout, project=_clients[sid][0]))
    try:
        while not task.done():
            await asyncio.wait({task}, timeout=PAGE_POLL_S)
            if not task.done() and sid not in PromptServer.instance.sockets:
                task.cancel()
                raise PageGone(f"the ComfyReel page running {action!r} was closed before it answered")
        return task.result()
    except asyncio.TimeoutError:
        raise ValueError(
            f"no ComfyReel page answered the {action!r} command within {timeout:.0f}s — "
            f"the project {project or '(any)'} must stay open in a browser tab")


@routes.post("/comfyreel/mcp_client")
async def post_client(request: web.Request) -> web.Response:
    body = await json_body(request)
    note_client(str(body.get("client_id") or ""), str(body.get("project") or ""))
    return web.json_response({"ok": True})


@routes.post("/comfyreel/mcp_command_result")
async def post_command_result(request: web.Request) -> web.Response:
    out, status = RELAY.resolve(await json_body(request), "command failed in the ComfyReel page")
    return web.json_response(out, status=status)
