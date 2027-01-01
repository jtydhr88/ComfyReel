from aiohttp import web
from server import PromptServer

from . import source_store
from ._common import bad_request, error, json_body, request_user, routes


def sources_changed() -> None:
    PromptServer.instance.send_sync("comfyreel.sources", {})


def source_of(data) -> dict:
    if not isinstance(data, dict) or not all(isinstance(data.get(k), str) and data[k] for k in ("path", "hash")):
        raise bad_request("source must have a path and a hash")
    return data


def _path(request: web.Request) -> str:
    path = request.query.get("path")
    if not path:
        raise bad_request("path is missing")
    return path


@routes.get("/comfyreel/sources")
async def list_sources(request: web.Request) -> web.Response:
    user = request_user(request)
    return web.json_response({"sources": source_store.list_sources(user), "workflows": source_store.list_workflow_links(user)})


@routes.get("/comfyreel/sources/graph")
async def get_graph(request: web.Request) -> web.Response:
    graph = source_store.get_graph(request_user(request), _path(request))
    return web.Response(text=graph, content_type="application/json") if graph is not None else error("source not found", 404)


@routes.put("/comfyreel/sources")
async def save_source(request: web.Request) -> web.Response:
    user, path = request_user(request), _path(request)
    graph = await json_body(request)
    if not graph:
        raise bad_request("body must be an API-format workflow object")
    digest, changed = source_store.save_source(user, path, graph)
    if changed:
        sources_changed()
    return web.json_response({"hash": digest})


@routes.post("/comfyreel/sources/move")
async def move_source(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    old, new = body.get("from"), body.get("to")
    if not all(isinstance(p, str) and p for p in (old, new)):
        raise bad_request("from and to must be workflow paths")
    if old != new:
        source_store.move_source(user, old, new)
        sources_changed()
    return web.json_response({"ok": True})
