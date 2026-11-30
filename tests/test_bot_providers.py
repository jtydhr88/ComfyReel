from __future__ import annotations

import pytest

from conftest import wait_bot_done as _wait_done, write_settings
from ComfyReel.bot import get_provider
from ComfyReel.bot.guide import CORE_MCP_TOOLS, HOST
from ComfyReel.bot.providers import BotEvent


@pytest.fixture()
def client(bot_client):
    return bot_client


def test_every_provider_is_registered_with_the_comfyreel_host():
    for provider_id in ("claude-code", "codex", "qwen-code", "deepseek-harness", "hermes", "codebuddy", "opencode",
                        "antigravity", "local-llm"):
        provider = get_provider(provider_id)
        assert provider is not None and provider._host is HOST
    assert HOST.name == "comfyreel" and HOST.core_tools == tuple(CORE_MCP_TOOLS)
    assert HOST.context_usage is True


def test_the_agent_runs_without_the_users_own_cli_setup_and_turns_are_timed():
    from ComfyReel.api.bot_turns import RUNNER

    assert HOST.quiet_home is True
    assert RUNNER.timer is not None and RUNNER.stop_grace is True and RUNNER.interim_text is True


async def test_the_web_search_setting_reaches_the_turn(client, fake_provider):
    write_settings(**{"bot-web-search": True})
    chat = (await (await client.post("/comfyreel/bot/chats", json={"provider": "fake-test", "project": "p"})).json())["chat"]
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "hi"})
    await _wait_done(client, chat["id"])
    assert fake_provider.last_turn.web_search is True


async def test_status_reports_models(client, fake_provider):
    resp = await client.get("/comfyreel/bot/status")
    data = await resp.json()
    entry = next(p for p in data["providers"] if p["id"] == "fake-test")
    assert entry["models"] == []


async def test_setting_reaches_provider(client, fake_provider):
    write_settings(**{"bot-model-fake-test": "shiny-model"})
    resp = await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-test"})
    chat = (await resp.json())["chat"]
    resp = await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "hello"})
    assert resp.status == 200
    await _wait_done(client, chat["id"])
    assert fake_provider.last_turn.model == "shiny-model"


async def test_stateless_provider_gets_history(client, fake_stateless):
    fake_stateless.script = [BotEvent(t="delta", text="first answer")]
    resp = await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-stateless"})
    chat = (await resp.json())["chat"]
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "first question"})
    await _wait_done(client, chat["id"])
    assert fake_stateless.last_turn.history == []
    fake_stateless.script = [BotEvent(t="delta", text="second answer")]
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "second question"})
    await _wait_done(client, chat["id"])
    assert fake_stateless.last_turn.history == [
        {"role": "user", "text": "first question"},
        {"role": "assistant", "text": "first answer"},
    ]


async def test_stateful_provider_gets_no_history(client, fake_provider):
    resp = await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-test"})
    chat = (await resp.json())["chat"]
    await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "one"})
    await _wait_done(client, chat["id"])
    assert fake_provider.last_turn.history is None


async def test_blank_setting_means_default(client, fake_provider):
    resp = await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-test"})
    chat = (await resp.json())["chat"]
    resp = await client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "hello"})
    assert resp.status == 200
    await _wait_done(client, chat["id"])
    assert fake_provider.last_turn.model == ""
