from __future__ import annotations

import asyncio
import time

from conftest import SENT, wait_bot_done

from ComfyReel.api.bot_turns import ACTIVE_TURNS
from ComfyReel.bot import register_provider
from ComfyReel.bot.providers import BotEvent


async def _busy_chat(client, provider):
    chat = (await (await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": provider})).json())["chat"]
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "go"})
    for _ in range(200):
        if chat["id"] in ACTIVE_TURNS and ACTIVE_TURNS[chat["id"]].blocks:
            return chat
        await asyncio.sleep(0.01)
    raise AssertionError("the turn did not start")


async def test_stop_ends_a_turn_whose_agent_does_not_return(bot_client, fake_provider, monkeypatch):
    stuck = type(fake_provider)()
    stuck.id = "fake-stuck"
    stuck.script = [BotEvent(t="thinking", text="planning"), BotEvent(t="delta", text="working")]
    stuck.gate = asyncio.Event()

    async def ignore(handle):
        stuck.stopped = True

    stuck.stop = ignore
    register_provider(stuck)
    monkeypatch.setattr("ComfyReel.bot.turns.STOP_GRACE_S", 0.2)
    chat = await _busy_chat(bot_client, "fake-stuck")
    started = time.monotonic()
    assert (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/stop")).status == 200
    assert time.monotonic() - started < 2
    assert chat["id"] not in ACTIVE_TURNS
    data = await wait_bot_done(bot_client, chat["id"])
    assistant = data["messages"][-1]
    assert assistant["status"] == "stopped" and stuck.stopped
    assert [b["type"] for b in assistant["blocks"]] == ["thinking", "text"]
    done = [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_done"]
    assert done[-1]["status"] == "stopped"
    thinking = [d for e, d in SENT if e == "comfyreel-bot" and d["event"] == "turn_thinking"]
    assert thinking[0]["text"] == "planning"


async def test_stop_of_an_agent_that_returns_keeps_its_own_result(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    fake_provider.script = [BotEvent(t="delta", text="hi")]
    chat = await _busy_chat(bot_client, "fake-test")
    assert (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/stop")).status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert data["messages"][-1]["status"] == "stopped" and data["chat"]["resume_token"] == "tok-abort"
