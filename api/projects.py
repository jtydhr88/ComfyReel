import json

from aiohttp import web

from . import project_store
from ._common import error, json_body, request_user, routes


def bad_request(message: str) -> web.HTTPBadRequest:
    return web.HTTPBadRequest(text=json.dumps({"error": message}), content_type="application/json")


def object_field(body: dict, key: str) -> dict:
    value = body.get(key)
    if not isinstance(value, dict):
        raise bad_request(f"{key} must be an object")
    return value


def stored(text: str | None, what: str) -> web.Response:
    return web.Response(text=text, content_type="application/json") if text is not None else error(f"{what} not found", 404)


@routes.get("/comfyreel/projects")
async def list_projects(request: web.Request) -> web.Response:
    return web.json_response({"projects": project_store.list_projects(request_user(request), request.query.get("trashed") == "1")})


@routes.get("/comfyreel/projects/{pid}")
async def get_project(request: web.Request) -> web.Response:
    project = project_store.get_project(request_user(request), request.match_info["pid"])
    if project is None and request.query.get("optional") == "1":
        return web.json_response(None)
    return stored(project, "project")


@routes.put("/comfyreel/projects/{pid}")
async def save_project(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    base = body.get("base")
    if not isinstance(base, int) or isinstance(base, bool):
        raise bad_request("base must be the revision the save starts from")
    try:
        entry = project_store.save_project(user, request.match_info["pid"], object_field(body, "project"), base)
    except project_store.Conflict as e:
        return web.json_response({"error": str(e), "rev": e.rev}, status=409)
    return web.json_response(entry)


@routes.patch("/comfyreel/projects/{pid}")
async def update_project(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    fields = {k: body[k] for k in ("name", "cover", "trashed") if k in body}
    if "name" in fields and not isinstance(fields["name"], str):
        raise bad_request("name must be a string")
    if "cover" in fields and not isinstance(fields["cover"], (str, type(None))):
        raise bad_request("cover must be a string or null")
    entry = project_store.update_project(user, request.match_info["pid"], fields)
    return web.json_response(entry) if entry else error("project not found", 404)


@routes.delete("/comfyreel/projects/{pid}")
async def delete_project(request: web.Request) -> web.Response:
    project_store.delete_project(request_user(request), request.match_info["pid"])
    return web.json_response({"ok": True})


@routes.post("/comfyreel/projects/{pid}/duplicate")
async def duplicate_project(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    entry = project_store.duplicate_project(user, request.match_info["pid"], str(body.get("name") or ""))
    return web.json_response(entry) if entry else error("project not found", 404)


@routes.get("/comfyreel/projects/{pid}/versions")
async def list_versions(request: web.Request) -> web.Response:
    return web.json_response({"versions": project_store.list_versions(request_user(request), request.match_info["pid"])})


@routes.post("/comfyreel/projects/{pid}/versions")
async def save_version(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    entry = project_store.save_version(user, request.match_info["pid"], object_field(body, "project"), str(body.get("label") or ""))
    return web.json_response(entry) if entry else error("project not found", 404)


@routes.get("/comfyreel/projects/{pid}/versions/{vid}")
async def get_version(request: web.Request) -> web.Response:
    return stored(project_store.get_version(request_user(request), request.match_info["pid"], request.match_info["vid"]), "version")


@routes.delete("/comfyreel/projects/{pid}/versions/{vid}")
async def delete_version(request: web.Request) -> web.Response:
    project_store.delete_version(request_user(request), request.match_info["pid"], request.match_info["vid"])
    return web.json_response({"ok": True})
