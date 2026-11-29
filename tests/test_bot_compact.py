from __future__ import annotations

import json

from conftest import wait_bot_done

from ComfyReel.api import chat_store
from ComfyReel.bot._cli_common import CliStreamParser
from ComfyReel.bot.guide import HOST
from ComfyReel.bot.providers import BotEvent


async def _chat(client, provider):
    return (await (await client.post("/comfyreel/bot/chats", json={"provider": provider, "project": "p"})).json())["chat"]


async def _say(client, chat, text):
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": text})
    return await wait_bot_done(client, chat["id"])


async def test_compaction_summarizes_and_starts_a_fresh_session(bot_client, fake_provider):
    chat = await _chat(bot_client, "fake-test")
    fake_provider.script = [BotEvent(t="delta", text="made i-1")]
    await _say(bot_client, chat, "make a cat")
    assert chat_store.get_chat(chat["id"])["resume_token"] == "tok-1"
    fake_provider.script = [BotEvent(t="delta", text="Goal: cat film. Node i-1 is the cat.")]
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/compact")
    assert resp.status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert fake_provider.last_turn.resume_token == "tok-1" and fake_provider.last_turn.mcp_endpoint == ""
    assert data["messages"][-1]["blocks"] == [{"type": "compact", "status": "done", "text": "Goal: cat film. Node i-1 is the cat."}]
    assert chat_store.get_chat(chat["id"])["resume_token"] == ""
    fake_provider.script = []
    await _say(bot_client, chat, "now a dog")
    assert fake_provider.last_turn.resume_token == ""
    assert fake_provider.last_turn.user_text.startswith("[Summary of the earlier conversation")
    assert "Node i-1 is the cat." in fake_provider.last_turn.user_text
    await _say(bot_client, chat, "and a bird")
    assert fake_provider.last_turn.resume_token == "tok-1" and "Summary" not in fake_provider.last_turn.user_text


async def test_stateless_history_restarts_from_the_summary(bot_client, fake_stateless):
    chat = await _chat(bot_client, "fake-stateless")
    await _say(bot_client, chat, "make a cat")
    fake_stateless.script = [BotEvent(t="delta", text="the cat is i-1")]
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/compact")
    await wait_bot_done(bot_client, chat["id"])
    fake_stateless.script = []
    await _say(bot_client, chat, "now a dog")
    assert fake_stateless.last_turn.history == [{"role": "user", "text": "[Summary of the earlier conversation, compressed to save context]\nthe cat is i-1"}]


async def test_compaction_needs_an_idle_chat_with_messages(bot_client, fake_provider):
    chat = await _chat(bot_client, "fake-test")
    assert (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/compact")).status == 409


def test_the_parser_reports_the_context_of_the_last_call():
    p = CliStreamParser(context_usage=HOST.context_usage)
    p.parse_line(json.dumps({"type": "assistant", "message": {"content": [], "usage": {"input_tokens": 10, "cache_read_input_tokens": 900, "cache_creation_input_tokens": 90}}}))
    p.parse_line(json.dumps({"type": "assistant", "message": {"content": [], "usage": {"input_tokens": 5, "cache_read_input_tokens": 1000, "cache_creation_input_tokens": 200}}}))
    p.parse_line(json.dumps({"type": "result", "usage": {"input_tokens": 15, "output_tokens": 30}}))
    assert p.usage["context_tokens"] == 1205


async def test_status_reports_the_context_window(bot_client, fake_provider):
    providers = (await (await bot_client.get("/comfyreel/bot/status")).json())["providers"]
    assert next(p for p in providers if p["id"] == "fake-test")["context_window"] == 0
    assert next(p for p in providers if p["id"] == "claude-code")["context_window"] == 200_000
