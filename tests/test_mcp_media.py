from __future__ import annotations

import asyncio

import server
from conftest import SENT

from ComfyReel.api import mcp_commands


def _rpc(name, arguments):
    return {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}


async def _relay(client, monkeypatch, name, arguments, reply):
    timeouts = []
    relay = mcp_commands.submit_command

    async def spy(action, args, project, timeout, client_id=""):
        timeouts.append(timeout)
        return await relay(action, args, project, timeout, client_id)

    monkeypatch.setattr("ComfyReel.api.mcp_tools.canvas.submit_command", spy)
    server.PromptServer.instance.sockets["page-1"] = object()
    await client.post("/comfyreel/mcp_client", json={"client_id": "page-1", "project": ""})
    call = asyncio.create_task(client.post("/comfyreel/mcp", json=_rpc(name, arguments)))
    for _ in range(200):
        commands = [d for e, d in SENT if e == "comfyreel-mcp-command"]
        if commands:
            break
        await asyncio.sleep(0.01)
    await client.post("/comfyreel/mcp_command_result", json={"command_id": commands[0]["id"], "ok": True, "result": reply})
    return commands[0], timeouts, (await (await call).json())["result"]


async def test_analyze_video_returns_the_contact_sheet_as_an_image(bot_client, monkeypatch):
    command, timeouts, result = await _relay(bot_client, monkeypatch, "analyze_video", {"id": "v-1"},
                                             {"duration": 8.0, "shots": [{"shot": 1, "start": 0, "end": 8}], "pngs": ["QUJD"]})
    assert (command["action"], command["args"]) == ("analyze_video", {"id": "v-1"})
    assert timeouts == [180.0]
    assert result["content"][1] == {"type": "image", "data": "QUJD", "mimeType": "image/png"}
    assert '"shots"' in result["content"][0]["text"]


async def test_extract_frames_passes_its_times(bot_client, monkeypatch):
    command, timeouts, result = await _relay(bot_client, monkeypatch, "extract_frames", {"id": "v-1", "times": [0, 4.5]},
                                             {"frames": [{"id": "i-1", "time": 0}, {"id": "i-2", "time": 4.5}]})
    assert command["args"] == {"id": "v-1", "times": [0, 4.5]}
    assert timeouts == [120.0]
    assert '"i-2"' in result["content"][0]["text"]


async def test_subtitles_and_transitions_are_relayed(bot_client, monkeypatch):
    subs = [{"start": 0, "end": 2, "text": "Hello"}]
    command, _, result = await _relay(bot_client, monkeypatch, "add_subtitles", {"id": "e-1", "subtitles": subs},
                                      {"id": "e-1", "subtitles": 1})
    assert (command["action"], command["args"]) == ("add_subtitles", {"id": "e-1", "subtitles": subs})
    assert result["isError"] is False
    SENT.clear()
    command, _, _ = await _relay(bot_client, monkeypatch, "add_transition", {"id": "e-1", "clip": 1, "type": "dissolve", "duration": 0.5},
                                 {"id": "e-1", "clip": 1})
    assert command["args"] == {"id": "e-1", "clip": 1, "type": "dissolve", "duration": 0.5}
