from __future__ import annotations

import asyncio
import json

from conftest import SENT
from test_mcp import _answer_commands, _open_page, _rpc

from ComfyReel.api import chat_store
from ComfyReel.api.bot_turns import ACTIVE_TURNS, _TurnState
from ComfyReel.bot.providers import TurnHandle


def _chat(run_mode="ask"):
    chat = chat_store.create_chat(user="default", project="p", provider="codex", run_mode=run_mode)
    msg = chat_store.create_message(chat_id=chat["id"], role="assistant", blocks=[], status="streaming")
    ACTIVE_TURNS[chat["id"]] = _TurnState(TurnHandle(), chat["id"], msg["id"], "")
    return chat


async def _types(client, **types):
    commands = await _answer_commands(client, lambda c: {"ok": True, "result": {"nodes": [{"id": i, "type": types.get(i[0], "image")} for i in c["args"]["ids"]]}})
    assert [c["action"] for c in commands] == ["get_canvas"]


async def _ask():
    for _ in range(200):
        asks = [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_ask"]
        if asks:
            return asks[0]
        await asyncio.sleep(0.01)
    raise AssertionError("no review card was sent")


def _run(client, chat, ids):
    return asyncio.create_task(client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc(
        "tools/call", {"name": "run_nodes", "arguments": {"ids": ids}})))


async def test_only_approved_nodes_run_and_the_agent_hears_about_the_rest(bot_client):
    chat = _chat()
    await _open_page(bot_client, project="p")
    call = _run(bot_client, chat, ["i-a", "i-b", "v-c"])
    await _types(bot_client)
    ask = await _ask()
    assert ask["kind"] == "gen_review" and ask["min_selections"] == 0
    answer = {"selected": ["i-a", "v-c"], "other_text": json.dumps({"edited": ["v-c", "zz"]})}
    assert (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json=answer)).status == 202
    commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": c["args"]["ids"], "skipped": []}})
    assert commands[0]["args"]["ids"] == ["i-a", "v-c"]
    result = json.loads((await (await call).json())["result"]["content"][0]["text"])
    assert result["rejected"] == ["i-b"] and result["edited"] == ["v-c"] and result["started"] == ["i-a", "v-c"]
    assert chat_store.get_chat(chat["id"])["run_mode"] == "ask"
    ACTIVE_TURNS.clear()


async def test_rejecting_everything_runs_nothing(bot_client):
    chat = _chat()
    await _open_page(bot_client, project="p")
    call = _run(bot_client, chat, ["i-a"])
    await _types(bot_client)
    ask = await _ask()
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": []})
    result = json.loads((await (await call).json())["result"]["content"][0]["text"])
    assert result["status"] == "declined" and result["rejected"] == ["i-a"]
    assert not [d for e, d in SENT if e == "comfyreel-mcp-command"]
    ACTIVE_TURNS.clear()


async def test_approve_always_switches_the_chat_to_auto(bot_client):
    chat = _chat()
    await _open_page(bot_client, project="p")
    call = _run(bot_client, chat, ["i-a"])
    await _types(bot_client)
    ask = await _ask()
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask['ask_id']}/answer", json={"selected": ["i-a", "always"]})
    await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": ["i-a"], "skipped": []}})
    result = json.loads((await (await call).json())["result"]["content"][0]["text"])
    assert "rejected" not in result
    assert chat_store.get_chat(chat["id"])["run_mode"] == "auto"
    ACTIVE_TURNS.clear()


async def test_auto_chats_run_without_a_review(bot_client):
    chat = _chat("auto")
    await _open_page(bot_client, project="p")
    call = _run(bot_client, chat, ["i-a"])
    commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": ["i-a"], "skipped": []}})
    await call
    assert commands[0]["args"]["ids"] == ["i-a"]
    assert not [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_ask"]
    ACTIVE_TURNS.clear()
