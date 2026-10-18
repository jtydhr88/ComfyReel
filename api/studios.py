from aiohttp import web

from . import studio_store
from ._common import error, json_body, routes
from .projects import object_field, stored, user_of


@routes.get("/comfyreel/studios")
async def list_studios(request: web.Request) -> web.Response:
    return web.json_response({"studios": studio_store.list_studios(user_of(request))})


@routes.get("/comfyreel/studios/{sid}")
async def get_studio(request: web.Request) -> web.Response:
    return stored(studio_store.get_studio(user_of(request), request.match_info["sid"]), "studio")


@routes.put("/comfyreel/studios/{sid}")
async def save_studio(request: web.Request) -> web.Response:
    user = user_of(request)
    body = await json_body(request)
    object_field(body, "meta")
    return web.json_response(studio_store.save_studio(user, request.match_info["sid"], body))


@routes.delete("/comfyreel/studios/{sid}")
async def delete_studio(request: web.Request) -> web.Response:
    studio_store.delete_studio(user_of(request), request.match_info["sid"])
    return web.json_response({"ok": True})


@routes.get("/comfyreel/studios/{sid}/versions")
async def list_versions(request: web.Request) -> web.Response:
    return web.json_response({"versions": studio_store.list_versions(user_of(request), request.match_info["sid"])})


@routes.post("/comfyreel/studios/{sid}/versions")
async def save_version(request: web.Request) -> web.Response:
    user = user_of(request)
    version = studio_store.save_version(user, request.match_info["sid"], await json_body(request))
    return web.json_response(version) if version else error("studio not found", 404)
