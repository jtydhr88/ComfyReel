from __future__ import annotations

import asyncio
import json

from test_mcp import _rpc
from test_review import _ask, _chat

from ComfyReel.api.bot_turns import ACTIVE_TURNS


async def _call(client, name, args, chat=None):
    url = f"/comfyreel/mcp?bot_chat={chat['id']}" if chat else "/comfyreel/mcp"
    return asyncio.create_task(client.post(url, json=_rpc("tools/call", {"name": name, "arguments": args})))


async def _result(call):
    result = (await (await call).json())["result"]
    return result["isError"], result["content"][0]["text"]


async def test_prompt_suggestions_are_shown_without_touching_the_canvas(bot_client):
    chat = _chat()
    error, text = await _result(await _call(bot_client, "suggest_prompts", {"items": [{"id": "i-1", "prompt": "a red kite"}, {"id": " ", "prompt": "x"}]}, chat))
    assert not error and json.loads(text)["count"] == 1
    error, text = await _result(await _call(bot_client, "suggest_prompts", {"items": [{"id": "i-1", "prompt": " "}]}, chat))
    assert error and "at least one" in text
    ACTIVE_TURNS.clear()


async def test_card_tools_tell_an_external_client_it_has_no_chat(bot_client):
    for name in ("plan", "suggest_prompts", "handoff", "episode_check"):
        error, text = await _result(await _call(bot_client, name, {}))
        assert error and text == f"{name} shows a card in a ComfyReel chat; an external MCP client has no chat"


async def test_episode_check_waits_for_the_user_and_passes_notes(bot_client):
    chat = _chat()
    call = await _call(bot_client, "episode_check", {"episode": 1, "total": 3, "title": "Episode 1: Fog", "summary": "They meet."}, chat)
    ask = await _ask()
    assert (ask["kind"], ask["episode"], ask["total"], ask["detail"]) == ("episode", 1, 3, "They meet.")
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": ["continue"], "other_text": "more rain"})
    error, text = await _result(call)
    assert not error and json.loads(text)["status"] == "continue" and json.loads(text)["notes"] == "more rain"
    ACTIVE_TURNS.clear()


async def test_write_the_rest_stops_asking_in_that_chat(bot_client):
    chat = _chat()
    call = await _call(bot_client, "episode_check", {"episode": 1, "total": 3}, chat)
    ask = await _ask()
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": ["all"]})
    assert "without calling episode_check" in (await _result(call))[1]
    error, text = await _result(await _call(bot_client, "episode_check", {"episode": 2, "total": 3}, chat))
    assert json.loads(text)["status"] == "continue"
    ACTIVE_TURNS.clear()


async def test_stop_and_bad_numbers(bot_client):
    chat = _chat()
    call = await _call(bot_client, "episode_check", {"episode": 2, "total": 5}, chat)
    ask = await _ask()
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": ["stop"]})
    assert json.loads((await _result(call))[1])["status"] == "stop"
    error, text = await _result(await _call(bot_client, "episode_check", {"episode": 3, "total": 3}, chat))
    assert error and "lower than total" in text
    ACTIVE_TURNS.clear()


async def test_canvases_list_read_search_create_and_open(bot_client):
    from ComfyReel.api import project_store
    project_store.save_project("default", "p", {"name": "Harbor", "nodes": [
        {"id": "i-1", "type": "image", "data": {"name": "Dawn", "prompt": "a harbor at dawn", "outputs": ["/api/view?filename=a.png"], "current": 0}},
        {"id": "t-2", "type": "text", "data": {"name": "Notes", "text": "gulls"}}], "edges": [{"source": "t-2", "target": "i-1"}]}, 0)
    chat = _chat()
    listed = json.loads((await _result(await _call(bot_client, "canvases", {"action": "list"}, chat)))[1])
    assert listed["canvases"] == [{"id": "p", "name": "Harbor", "updated": listed["canvases"][0]["updated"], "current": True}]
    read = json.loads((await _result(await _call(bot_client, "canvases", {"action": "read", "id": "p"}, chat)))[1])
    assert read["nodes"][0] == {"id": "i-1", "type": "image", "name": "Dawn", "prompt": "a harbor at dawn", "output": "/api/view?filename=a.png"}
    assert read["links"] == [{"source": "t-2", "target": "i-1"}]
    found = json.loads((await _result(await _call(bot_client, "canvases", {"action": "search", "query": "GULL"}, chat)))[1])
    assert [(n["canvas"], n["id"]) for n in found["nodes"]] == [("p", "t-2")]
    made = json.loads((await _result(await _call(bot_client, "canvases", {"action": "create", "name": "Storyboard B"}, chat)))[1])
    assert json.loads(project_store.get_project("default", made["id"]))["nodes"] == []
    opened = json.loads((await _result(await _call(bot_client, "canvases", {"action": "open", "id": made["id"]}, chat)))[1])
    assert (opened["status"], opened["name"]) == ("offered", "Storyboard B")
    error, text = await _result(await _call(bot_client, "canvases", {"action": "read", "id": "nope"}, chat))
    assert error and "no canvas" in text
    ACTIVE_TURNS.clear()
