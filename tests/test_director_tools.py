from __future__ import annotations

import asyncio

import pytest
from conftest import SENT

from ComfyReel.api import chat_store
from ComfyReel.api.bot_turns import ACTIVE_TURNS, QUEUED, _TurnState
from ComfyReel.bot.guide import HOST
from ComfyReel.bot.providers import TurnHandle
from ComfyReel.bot.subagents import SUBAGENTS_OFF


def _rpc(name, arguments):
    return {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}


def _turn(provider="codex"):
    chat = chat_store.create_chat(user="default", project="p", provider=provider)
    msg = chat_store.create_message(chat_id=chat["id"], role="assistant", blocks=[], status="streaming")
    ACTIVE_TURNS[chat["id"]] = _TurnState(TurnHandle(), chat["id"], msg["id"], "", subagents=True)
    return chat


async def _asked():
    for _ in range(200):
        asks = [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_ask"]
        if asks:
            return asks[0]
        await asyncio.sleep(0.01)
    raise AssertionError("no ask was sent")


STEPS = [{"title": "Write the script"}, {"title": "Generate shots", "status": "running"}, {"title": " "}]


async def test_a_plan_without_confirm_is_only_shown(bot_client):
    chat = _turn()
    data = await (await bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("plan", {"title": "Film", "steps": STEPS}))).json()
    assert '"shown"' in data["result"]["content"][0]["text"] and '"steps": 2' in data["result"]["content"][0]["text"]
    assert not [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_ask"]
    ACTIVE_TURNS.clear()


async def test_a_confirmed_plan_waits_for_the_user(bot_client):
    chat = _turn()
    call = asyncio.create_task(bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("plan", {"title": "Film", "steps": STEPS, "confirm": True})))
    ask = await _asked()
    assert ask["kind"] == "plan" and ask["allow_other"] is True
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": [], "other_text": "fewer shots"})
    text = (await (await call).json())["result"]["content"][0]["text"]
    assert '"revise"' in text and "fewer shots" in text
    ACTIVE_TURNS.clear()


async def test_a_plan_needs_steps(bot_client):
    chat = _turn()
    data = await (await bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("plan", {"title": "x", "steps": []}))).json()
    assert data["result"]["isError"] is True and "steps" in data["result"]["content"][0]["text"]
    ACTIVE_TURNS.clear()


async def test_subagents_run_in_parallel_sessions_on_the_same_canvas(bot_client, fake_provider):
    from ComfyReel.bot.providers import BotEvent
    fake_provider.script = [BotEvent(t="tool_use", name="mcp__comfyreel__add_node", input={}), BotEvent(t="delta", text="made i-1")]
    chat = _turn("fake-test")
    agents = [{"name": "hero", "task": "draw the hero"}, {"task": "draw the villain"}, {"task": " "}]
    data = await (await bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("run_subagents", {"agents": agents}))).json()
    text = data["result"]["content"][0]["text"]
    assert data["result"]["isError"] is False
    assert text.count('"status": "done"') == 2 and '"name": "hero"' in text and '"tools": ["add_node"]' in text
    turn = fake_provider.last_turn
    assert turn.chat_id.startswith(chat["id"] + "-sub") and turn.resume_token is None
    assert turn.mcp_endpoint.endswith(f"bot_chat={chat['id']}") and "draw the" in turn.user_text
    assert ACTIVE_TURNS[chat["id"]].children == []
    ACTIVE_TURNS.clear()


async def test_stopping_the_turn_stops_its_subagents(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    chat = _turn("fake-test")
    call = asyncio.create_task(bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("run_subagents", {"agents": [{"task": "a"}]})))
    for _ in range(200):
        if ACTIVE_TURNS[chat["id"]].children:
            break
        await asyncio.sleep(0.01)
    nested = await (await bot_client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc("run_subagents", {"agents": [{"task": "b"}]}))).json()
    assert nested["result"]["isError"] is True
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/stop")
    text = (await (await call).json())["result"]["content"][0]["text"]
    assert "cancelled" in text and ACTIVE_TURNS[chat["id"]].children == []
    ACTIVE_TURNS.clear()


async def test_handoff_offers_a_mode_and_rejects_unknown_ones(bot_client):
    url = f"/comfyreel/mcp?bot_chat={_turn()['id']}"
    ok = await (await bot_client.post(url, json=_rpc("handoff", {"mode": "original", "request": "write a 3-episode drama"}))).json()
    assert '"offered"' in ok["result"]["content"][0]["text"]
    bad = await (await bot_client.post(url, json=_rpc("handoff", {"mode": "music", "request": "x"}))).json()
    assert bad["result"]["isError"] is True
    ACTIVE_TURNS.clear()


async def test_a_handed_off_request_shows_its_source_chat(bot_client, fake_provider):
    from conftest import wait_bot_done
    chat = (await (await bot_client.post("/comfyreel/bot/chats", json={"provider": "fake-test", "project": "p"})).json())["chat"]
    body = {"text": "write a 3-episode drama", "source": {"chat_id": "c-old", "title": "Rainy night"}}
    user = (await (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json=body)).json())["user_message"]
    assert user["blocks"][0] == {"type": "source", "chat_id": "c-old", "title": "Rainy night"}
    await wait_bot_done(bot_client, chat["id"])


async def _tool_names(client, query=""):
    listed = await (await client.post(f"/comfyreel/mcp{query}", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})).json()
    return {t["name"] for t in listed["result"]["tools"]}


@pytest.mark.parametrize("on", [False, True])
async def test_the_switch_sent_with_a_message_decides_whether_its_turn_has_subagents(bot_client, fake_provider, on):
    fake_provider.gate = asyncio.Event()
    chat = chat_store.create_chat(user="default", project="p", provider="fake-test")
    url, query = f"/comfyreel/bot/chats/{chat['id']}", f"?bot_chat={chat['id']}"
    for text in ("draw", "queued"):
        assert (await bot_client.post(url + "/send", json={"text": text, **({"subagents": True} if on else {})})).status == 200
    assert QUEUED.pop(chat["id"])[0]["subagents"] is on
    assert ("run_subagents" in await _tool_names(bot_client, query)) is on
    assert "run_subagents" not in await _tool_names(bot_client)
    if not on:
        refusal = (await (await bot_client.post(f"/comfyreel/mcp{query}", json=_rpc("run_subagents", {"agents": [{"task": "a"}]}))).json())["result"]
        assert refusal["isError"] is True and SUBAGENTS_OFF in refusal["content"][0]["text"]
    await bot_client.post(url + "/stop")


def test_the_guide_does_not_mention_subagents():
    assert not [text for text in (HOST.claude_prompt, HOST.local_llm_prompt, HOST.codex_instructions, HOST.qwen_guide) if "agents" in text]
