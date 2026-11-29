import re

from aiohttp import web

from . import action_store
from ._common import bad_request, json_body, request_user, routes

_ID = re.compile(r"^[\w-]{1,64}$")


def _id(request: web.Request) -> str:
    action_id = request.match_info["id"]
    if not _ID.match(action_id):
        raise bad_request("bad action id")
    return action_id


def _action(body: dict, action_id: str) -> dict:
    if body.get("version") != 1 or body.get("id") != action_id:
        raise bad_request("body must be an action with version 1 and the id of the URL")
    if not isinstance(body.get("name"), str) or not body["name"].strip():
        raise bad_request("name must be a non-empty string")
    io = body.get("io")
    if not isinstance(io, dict) or not isinstance(io.get("inputs"), list) or not isinstance(io.get("outputs"), list):
        raise bad_request("io must have inputs and outputs lists")
    if not isinstance(body.get("workflow"), dict) or not body["workflow"]:
        raise bad_request("workflow must be an API-format workflow object")
    if not isinstance(body.get("nodes", {}), dict):
        raise bad_request("nodes must be an object")
    return body


@routes.get("/comfyreel/custom-actions")
async def list_actions(request: web.Request) -> web.Response:
    return web.json_response({"actions": action_store.list_actions(request_user(request))})


@routes.put("/comfyreel/custom-actions/{id}")
async def save_action(request: web.Request) -> web.Response:
    user = request_user(request)
    action_id = _id(request)
    action_store.save_action(user, _action(await json_body(request), action_id))
    return web.json_response({"id": action_id})


@routes.delete("/comfyreel/custom-actions/{id}")
async def delete_action(request: web.Request) -> web.Response:
    action_store.delete_action(request_user(request), _id(request))
    return web.json_response({"ok": True})
