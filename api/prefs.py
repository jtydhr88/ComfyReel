from aiohttp import web

from . import pref_store
from ._common import error, json_body, request_user, routes


def _key(request: web.Request) -> str | None:
    key = request.match_info["key"]
    return key if key in pref_store.KEYS else None


@routes.get("/comfyreel/prefs/{key}")
async def get_pref(request: web.Request) -> web.Response:
    key = _key(request)
    if key is None:
        return error("unknown preference", 404)
    return web.json_response({"value": pref_store.get_pref(request_user(request), key)})


@routes.put("/comfyreel/prefs/{key}")
async def set_pref(request: web.Request) -> web.Response:
    key = _key(request)
    if key is None:
        return error("unknown preference", 404)
    user = request_user(request)
    body = await json_body(request)
    pref_store.set_pref(user, key, body.get("value"))
    return web.json_response({"ok": True})
