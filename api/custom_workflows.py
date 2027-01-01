import re

from aiohttp import web

from . import workflow_store
from ._common import bad_request, error, json_body, request_user, routes
from .sources import source_of, sources_changed

_NAME = re.compile(r"^[\w-]{1,40}$")
_FILE = re.compile(r'^[^\/:*?"<>|]{1,200}\.json$')


def _action(request: web.Request) -> str:
    action = request.match_info["action"]
    if not _NAME.match(action):
        raise bad_request("bad feature name")
    return action


def _file(request: web.Request) -> str:
    file = request.match_info["file"]
    if not _FILE.match(file):
        raise bad_request("file must be a .json name")
    return file


@routes.get("/comfyreel/custom-workflows/{action}")
async def list_files(request: web.Request) -> web.Response:
    return web.json_response({"files": workflow_store.list_files(request_user(request), _action(request))})


@routes.get("/comfyreel/custom-workflows/{action}/{file}")
async def get_workflow(request: web.Request) -> web.Response:
    graph = workflow_store.get_workflow(request_user(request), _action(request), _file(request))
    return web.Response(text=graph, content_type="application/json") if graph is not None else error("workflow not found", 404)


@routes.put("/comfyreel/custom-workflows/{action}/{file}")
async def save_workflow(request: web.Request) -> web.Response:
    user = request_user(request)
    action, file = _action(request), _file(request)
    source = source_of(dict(request.query)) if "path" in request.query else None
    workflow_store.save_workflow(user, action, file, await json_body(request), source)
    sources_changed()
    return web.json_response({"file": file})


@routes.delete("/comfyreel/custom-workflows/{action}/{file}")
async def delete_workflow(request: web.Request) -> web.Response:
    workflow_store.delete_workflow(request_user(request), _action(request), _file(request))
    sources_changed()
    return web.json_response({"ok": True})
