from __future__ import annotations

import asyncio

from conftest import write_settings
from test_mcp import _answer_commands, _open_page, _rpc

from ComfyReel.api.settings import SETTINGS_SPEC

RUNS = {"run_nodes": {"ids": ["i-1"]}, "apply_tool": {"id": "i-1", "tool": "upscale"},
        "script_action": {"id": "s-1", "action": "generate_shots"}, "assemble_cut": {"ids": ["v-1"]}}


async def _call(client, name, args, query=""):
    return (await (await client.post(f"/comfyreel/mcp{query}", json=_rpc("tools/call", {"name": name, "arguments": args}))).json())["result"]


def test_external_clients_can_generate_by_default():
    assert SETTINGS_SPEC["bot-external-runs"] is True


async def test_with_the_setting_off_an_external_client_is_told_to_ask_the_user(bot_client):
    write_settings(**{"bot-external-runs": False})
    for name, args in RUNS.items():
        result = await _call(bot_client, name, args)
        assert result["isError"] is True, name
        assert "External MCP clients can generate" in result["content"][0]["text"]


async def test_with_the_setting_off_reading_still_works_and_the_panel_chat_still_runs(bot_client):
    from test_review import _chat

    from ComfyReel.api.bot_turns import ACTIVE_TURNS

    write_settings(**{"bot-external-runs": False})
    await _open_page(bot_client, project="p")
    read = asyncio.create_task(_call(bot_client, "focus", {"ids": ["x"]}, "?project=p"))
    await _answer_commands(bot_client, lambda c: {"ok": True, "result": {}})
    assert (await read)["isError"] is False
    chat = _chat(run_mode="auto")
    run = asyncio.create_task(_call(bot_client, "run_nodes", {"ids": ["i-1"]}, f"?bot_chat={chat['id']}"))
    await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"started": ["i-1"]}})
    assert (await run)["isError"] is False
    ACTIVE_TURNS.clear()
