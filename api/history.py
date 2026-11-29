from aiohttp import web

from . import history_store
from ._common import bad_request, json_body, request_user, routes

def _entries(user: str) -> web.Response:
    return web.json_response({"entries": history_store.list_history(user)})


def _item(raw) -> dict:
    ok = isinstance(raw, dict) and isinstance(raw.get("src"), str) and raw["src"] and isinstance(raw.get("kind"), str)
    ok = ok and isinstance(raw.get("created"), (int, float)) and all(isinstance(raw.get(k, ""), str) for k in history_store.TEXT)
    if not ok or not isinstance(raw.get("rating", 0), int):
        raise bad_request("each entry needs a src, a kind, a created time and text fields")
    return {**raw, "created": int(raw["created"])}


@routes.get("/comfyreel/history")
async def list_history(request: web.Request) -> web.Response:
    return _entries(request_user(request))


@routes.post("/comfyreel/history")
async def add_history(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    items = body.get("items")
    if not isinstance(items, list):
        raise bad_request("items must be a list")
    history_store.add_history(user, [_item(i) for i in items], body.get("at") == "end")
    return _entries(user)


@routes.patch("/comfyreel/history")
async def mark_history(request: web.Request) -> web.Response:
    user = request_user(request)
    body = await json_body(request)
    srcs = body.get("srcs")
    if not isinstance(srcs, list) or not all(isinstance(x, str) for x in srcs):
        raise bad_request("srcs must be a list of strings")
    fields = {}
    if "rating" in body:
        if not isinstance(body["rating"], int) or isinstance(body["rating"], bool):
            raise bad_request("rating must be a number")
        fields["rating"] = body["rating"]
    if body.get("removed") is True:
        fields["removed"] = True
    if not fields:
        raise bad_request("nothing to change")
    history_store.mark_history(user, srcs, fields)
    return _entries(user)
