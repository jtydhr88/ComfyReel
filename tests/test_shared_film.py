from __future__ import annotations

import asyncio
import json

import pytest
from conftest import SENT, write_settings
from test_mcp import _answer_commands, _open_page, _rpc
from test_review import _chat, _types

from ComfyReel.api import chat_store
from ComfyReel.api.bot_turns import ACTIVE_TURNS
from ComfyReel.bot import bot_asks, mcp_server, shared_tools

FILM = {"film": "credits", "title": "Credits", "workflow": {}, "graph": {"nodes": []}, "output": "19", "fields": [], "media": [], "fps": 30}
RENDERS = []


async def _render(args: dict) -> dict:
    RENDERS.append(args)
    return {"state": "done"}


async def _film(args: dict) -> dict:
    if args.get("op") == "edit":
        raise ValueError("size: 120 is above 90")
    return {"film": args["film"], "title": f"Title of {args['film']}"}


async def _deliver(args: dict) -> dict:
    place = shared_tools.current().get("film")
    return await place(FILM) if place else {"placed": None}


@pytest.fixture(autouse=True)
def pack():
    RENDERS.clear()
    spec = {"inputSchema": {"type": "object"}, "description": "x"}
    shared_tools.register("films", lambda: {
        "c2v_render": {**spec, "title": "Render", "titles": {"zh": "渲染"}, "handler": _render}, "c2v_film": {**spec, "handler": _film}, "c2v_deliver": {**spec, "handler": _deliver}})
    yield
    shared_tools.unregister("films")
    ACTIVE_TURNS.clear()


async def _call(client, name, args, query=""):
    return (await (await client.post(f"/comfyreel/mcp{query}", json=_rpc("tools/call", {"name": name, "arguments": args}))).json())["result"]


async def test_the_external_switch_covers_the_render_of_a_film(bot_client):
    write_settings(**{"bot-external-runs": False})
    off = await _call(bot_client, "c2v_render", {"film": "credits"}, "?project=p")
    assert off["isError"] and "External MCP clients can generate" in off["content"][0]["text"] and not RENDERS
    write_settings(**{"bot-external-runs": True})
    assert not (await _call(bot_client, "c2v_render", {"film": "credits"}, "?project=p"))["isError"] and RENDERS


async def test_a_film_goes_to_the_page_of_its_project(bot_client):
    await _open_page(bot_client, project="p")
    call = asyncio.create_task(_call(bot_client, "c2v_deliver", {}, "?project=p"))
    commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"node": "v-1"}})
    assert commands[0]["action"] == "place_film" and commands[0]["project"] == "p"
    assert commands[0]["args"]["film"]["film"] == "credits" and "graph" not in commands[0]["args"]["film"]
    assert commands[0]["args"]["film"]["fps"] == 30
    told = json.loads((await call)["content"][0]["text"])
    assert told["node"] == "v-1" and "no workflow and no file" in told["in_reply"]
    assert json.loads((await _call(bot_client, "c2v_deliver", {}))["content"][0]["text"]) == {"placed": None}


async def test_a_tool_reads_what_the_node_of_a_film_holds(bot_client):
    async def read(args: dict) -> dict:
        ask = shared_tools.current().get("film_values")
        return {"held": await ask(args["film"]) if ask else "no hook"}

    async def held(query):
        return json.loads((await _call(bot_client, "c2v_read", {"film": "credits"}, query))["content"][0]["text"])["held"]

    shared_tools.register("films", lambda: {"c2v_read": {"inputSchema": {"type": "object"}, "description": "x", "handler": read}})
    assert await held("") == "no hook"
    assert await held("?project=p") is None
    assert await held(f"?bot_chat={_chat(run_mode='auto')['id']}") is None
    await _open_page(bot_client, project="p")
    for values in ([{"node": "2", "input": "src", "value": "b.png [input]"}], None):
        call = asyncio.create_task(held("?project=p"))
        commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"values": values}})
        assert [(c["action"], c["project"], c["args"]) for c in commands] == [("film_values", "p", {"film": "credits"})]
        assert await call == values


async def _answer(choice):
    for _ in range(200):
        if bot_asks.PENDING:
            assert len(bot_asks.PENDING) == 1
            ask = next(iter(bot_asks.PENDING.values()))
            bot_asks.resolve_ask(ask.id, "answered", [choice], "")
            return ask.spec
        await asyncio.sleep(0.01)
    raise AssertionError("no card was shown")


async def test_a_chat_that_asks_first_asks_once_for_all_films_of_a_request(bot_client):
    chat = _chat(run_mode="ask")
    query = f"?bot_chat={chat['id']}"

    def render(film):
        return asyncio.create_task(_call(bot_client, "c2v_render", {"film": film}, query))

    first = render("a")
    spec = await _answer("cancel")
    assert (spec["action"], spec["detail"]) == ("film", "Title of a")
    assert json.loads((await first)["content"][0]["text"])["cancelled"] and not RENDERS
    both = [render("a"), render("b")]
    await _answer("run")
    assert [json.loads((await call)["content"][0]["text"])["state"] for call in both] == ["done"] * 2
    assert not (await _call(bot_client, "c2v_render", {"film": "c"}, query))["isError"] and not bot_asks.PENDING
    assert chat_store.get_chat(chat["id"])["run_mode"] == "ask"
    ACTIVE_TURNS[chat["id"]].message_id = "the next request"
    after = render("a")
    await _answer("cancel")
    assert json.loads((await after)["content"][0]["text"])["cancelled"]


async def test_the_node_of_an_approved_film_runs_without_a_second_question(bot_client):
    chat = _chat(run_mode="ask")
    query = f"?bot_chat={chat['id']}"
    await _open_page(bot_client, project="p")
    render = asyncio.create_task(_call(bot_client, "c2v_render", {"film": "credits"}, query))
    await _answer("run")
    await render
    deliver = asyncio.create_task(_call(bot_client, "c2v_deliver", {}, query))
    await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"node": "v-1"}})
    await deliver
    run = asyncio.create_task(_call(bot_client, "run_nodes", {"ids": ["v-1"]}, query))
    await _types(bot_client, v="motion")
    commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": ["v-1"]}})
    assert commands[-1]["args"]["ids"] == ["v-1"] and not bot_asks.PENDING
    await run


async def test_answers_to_the_agent_of_a_chat_ask_for_notes_in_the_users_language(bot_client):
    chat_query = f"?bot_chat={_chat(run_mode='auto')['id']}"
    outside = await _call(bot_client, "c2v_film", {"film": "credits"}, "?project=p")
    assert "next_note" not in json.loads(outside["content"][0]["text"])
    answer = await _call(bot_client, "c2v_film", {"film": "credits"}, chat_query)
    assert "in the language of the user's messages" in json.loads(answer["content"][0]["text"])["next_note"]
    refused = await _call(bot_client, "c2v_film", {"film": "credits", "op": "edit"}, chat_query)
    assert refused["isError"] and refused["content"][0]["text"].startswith("ValueError: size: 120 is above 90\n")
    assert "in the language of the user's messages" in refused["content"][0]["text"]


async def test_films_rendered_again_on_their_nodes_and_new_ones_are_one_question(bot_client):
    chat = _chat(run_mode="ask")
    query = f"?bot_chat={chat['id']}"
    await _open_page(bot_client, project="p")

    def run(*ids):
        return asyncio.create_task(_call(bot_client, "run_nodes", {"ids": list(ids)}, query))

    async def started(call, ids):
        commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": c["args"]["ids"]}})
        assert commands[-1]["args"]["ids"] == ids and not bot_asks.PENDING
        await call

    again = run("v-1")
    await _types(bot_client, v="motion")
    new = asyncio.create_task(_call(bot_client, "c2v_render", {"film": "new"}, query))
    spec = await _answer("v-1")
    assert spec["kind"] == "gen_review"
    await started(again, ["v-1"])
    assert not (await new)["isError"] and RENDERS

    ACTIVE_TURNS[chat["id"]].message_id = "the next request"
    new = asyncio.create_task(_call(bot_client, "c2v_render", {"film": "new"}, query))
    assert (await _answer("run"))["action"] == "film"
    await new
    again = run("v-1", "v-2")
    await _types(bot_client, v="motion")
    await started(again, ["v-1", "v-2"])
    mixed = run("v-1", "i-1")
    await _types(bot_client, v="motion")
    assert [o["id"] for o in (await _answer("i-1"))["options"]] == ["i-1", "always"]
    await started(mixed, ["v-1", "i-1"])


async def test_a_film_the_user_turned_down_leaves_the_question_for_the_next(bot_client):
    chat = _chat(run_mode="ask")
    query = f"?bot_chat={chat['id']}"
    await _open_page(bot_client, project="p")
    again = asyncio.create_task(_call(bot_client, "run_nodes", {"ids": ["v-1", "v-2"]}, query))
    await _types(bot_client, v="motion")
    await _answer("v-1")
    await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": c["args"]["ids"]}})
    await again
    new = asyncio.create_task(_call(bot_client, "c2v_render", {"film": "new"}, query))
    await _answer("cancel")
    assert json.loads((await new)["content"][0]["text"])["cancelled"] and not RENDERS


async def test_the_panel_hears_the_frame_a_render_is_at(bot_client, monkeypatch):
    monkeypatch.setattr(mcp_server, "PROGRESS_SHOWN_S", 0.02)

    async def slow(_args: dict) -> dict:
        shared_tools.report("render of credits: node 19, frame 3 of 90")
        await asyncio.sleep(0.1)
        return {"state": "done"}

    shared_tools.register("films", lambda: {"c2v_render": {"inputSchema": {"type": "object"}, "description": "x", "handler": slow}})
    chat = _chat(run_mode="auto")
    SENT.clear()
    await _call(bot_client, "c2v_render", {"film": "credits"}, f"?bot_chat={chat['id']}")
    told = [e for _, e in SENT if e.get("event") == "turn_tool_progress"]
    assert [(e["chat_id"], e["name"], e["input"], e["text"]) for e in told] == [
        (chat["id"], "c2v_render", {"film": "credits"}, "render of credits: node 19, frame 3 of 90")]


async def test_the_panel_reads_the_titles(bot_client):
    assert await (await bot_client.get("/comfyreel/bot/tool_titles?locale=zh")).json() == {"c2v_render": "渲染"}
