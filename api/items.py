from aiohttp import web

from . import item_store
from ._common import bad_request, json_body, request_user, routes

KIND = "{kind:" + "|".join(item_store.COLLECTIONS) + "}"


def _items(body: dict) -> list[dict]:
    items = body.get("items")
    if not isinstance(items, list) or not all(isinstance(i, dict) and isinstance(i.get("id"), str) and i["id"] for i in items):
        raise bad_request("items must be a list of objects with an id")
    if len({i["id"] for i in items}) != len(items):
        raise bad_request("items must have distinct ids")
    return items


@routes.get(f"/comfyreel/{KIND}")
async def list_items(request: web.Request) -> web.Response:
    return web.json_response({"items": item_store.list_items(request_user(request), request.match_info["kind"])})


@routes.post(f"/comfyreel/{KIND}")
async def put_items(request: web.Request) -> web.Response:
    user = request_user(request)
    item_store.put_items(user, request.match_info["kind"], _items(await json_body(request)))
    return web.json_response({"ok": True})


@routes.delete(f"/comfyreel/{KIND}/{{iid}}")
async def delete_item(request: web.Request) -> web.Response:
    item_store.delete_item(request_user(request), request.match_info["kind"], request.match_info["iid"])
    return web.json_response({"ok": True})
