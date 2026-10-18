from __future__ import annotations

import pytest

from ComfyReel.api import bot_workspace, chat_store


def _rpc(name, arguments, rid=1):
    return {"jsonrpc": "2.0", "id": rid, "method": "tools/call", "params": {"name": name, "arguments": arguments}}


async def _call(client, chat, name, arguments):
    data = await (await client.post(f"/comfyreel/mcp?bot_chat={chat['id']}", json=_rpc(name, arguments))).json()
    return data["result"]


async def test_files_round_trip_inside_the_project_workspace(bot_client, fresh_user_dir):
    chat = chat_store.create_chat(user="default", project="p1", provider="codex")
    result = await _call(bot_client, chat, "write_file", {"path": "notes/outline.md", "text": "# Plan\n"})
    assert result["isError"] is False
    await _call(bot_client, chat, "write_file", {"path": "notes/outline.md", "text": "- shot 1\n", "append": True})
    assert (fresh_user_dir / "user" / "default" / "comfyreel" / "workspace" / "p1" / "notes" / "outline.md").read_text(encoding="utf-8") == "# Plan\n- shot 1\n"
    listed = await _call(bot_client, chat, "list_files", {})
    assert '"notes/outline.md"' in listed["content"][0]["text"]
    read = await _call(bot_client, chat, "read_file", {"path": "notes/outline.md"})
    assert "shot 1" in read["content"][0]["text"]
    view = await (await bot_client.get("/comfyreel/bot/workspace", params={"project": "p1", "path": "notes/outline.md"})).json()
    assert view["text"] == "# Plan\n- shot 1\n"


@pytest.mark.parametrize("path", ["../other/x.md", "notes/../../x.md", "/etc/passwd", "C:/x.md", "\\x.md", ""])
async def test_paths_cannot_leave_the_workspace(bot_client, path):
    chat = chat_store.create_chat(user="default", project="p1", provider="codex")
    result = await _call(bot_client, chat, "write_file", {"path": path, "text": "x"})
    assert result["isError"] is True


def test_project_names_cannot_escape(fresh_user_dir):
    for project in ["", "..", "a/b", "a\\b", "c:x"]:
        with pytest.raises(ValueError):
            bot_workspace.root("default", project)


async def test_the_viewer_route_reports_missing_files(bot_client):
    resp = await bot_client.get("/comfyreel/bot/workspace", params={"project": "p1", "path": "missing.md"})
    assert resp.status == 404
    listing = await (await bot_client.get("/comfyreel/bot/workspace", params={"project": "p1"})).json()
    assert listing == {"files": []}
