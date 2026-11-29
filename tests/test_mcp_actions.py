from __future__ import annotations

import asyncio

import pytest
from test_mcp import _answer_commands, _open_page, _rpc

from ComfyReel.api.mcp_tools import TOOLS
from ComfyReel.api.mcp_tools.validate import problem


async def _tools(client) -> dict:
    return {t["name"]: t for t in (await (await client.post("/comfyreel/mcp", json=_rpc("tools/list"))).json())["result"]["tools"]}


async def test_the_action_tools_are_listed_with_their_fields(bot_client):
    tools = await _tools(bot_client)
    assert set(tools["run_action"]["inputSchema"]["properties"]) == {"action", "inputs", "params", "prompt"}
    assert tools["run_action"]["inputSchema"]["required"] == ["action"]
    assert tools["custom_action"]["inputSchema"]["properties"]["op"]["enum"] == ["rules", "inspect", "save", "delete"]
    assert tools["list_actions"]["inputSchema"]["properties"] == {}
    assert "custom" in tools["add_node"]["inputSchema"]["properties"]["kind"]["enum"]
    assert {"action", "params"} <= set(tools["add_node"]["inputSchema"]["properties"])
    assert {"action", "params"} <= set(tools["update_node"]["inputSchema"]["properties"])


@pytest.mark.parametrize("name, args", [
    ("list_actions", {}),
    ("run_action", {"action": "blend1", "inputs": ["i-1", "i-2"], "params": {"Mix": 0.8}, "prompt": "soft"}),
    ("run_action", {"action": "blend1", "inputs": {"Base": "i-1"}}),
    ("custom_action", {"op": "save", "name": "Shrink", "workflow": {"1": {"class_type": "SaveImage", "inputs": {}}}}),
    ("apply_tool", {"id": "i-1", "tool": "action:scale1", "params": {"Scale": 2}}),
])
async def test_action_calls_are_relayed_to_the_page_unchanged(bot_client, name, args):
    await _open_page(bot_client)
    call = asyncio.create_task(bot_client.post("/comfyreel/mcp", json=_rpc("tools/call", {"name": name, "arguments": args})))
    commands = await _answer_commands(bot_client, lambda c: {"ok": True, "result": {"id": "c-1"}})
    assert (commands[0]["action"], commands[0]["args"]) == (name, args)
    assert (await (await call).json())["result"]["isError"] is False


def test_custom_action_needs_a_known_op():
    schema = TOOLS["custom_action"]["inputSchema"]
    assert "op must be one of rules, inspect, save, delete" in problem("custom_action", schema, {"op": "remove"})
    assert problem("custom_action", schema, {"op": "inspect", "workflow": {"1": {}}}) is None
