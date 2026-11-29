from __future__ import annotations

import asyncio

import pytest

from conftest import SENT, wait_bot_done, write_settings

from ComfyReel.api import chat_store
from ComfyReel.bot import bot_asks
from ComfyReel.api.bot import reap_stale_messages
from ComfyReel.api.bot_turns import ACTIVE_TURNS, begin_turn
from ComfyReel.bot.providers import BotEvent


async def _chat(client, provider="fake-test", headers=None):
    resp = await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": provider}, headers=headers)
    assert resp.status == 200
    return (await resp.json())["chat"]


async def test_everything_is_off_by_default(bot_client):
    write_settings(**{"enable-mcp": False, "enable-bot": False})
    assert (await (await bot_client.get("/comfyreel/bot/status")).json()) == {"enabled": False, "user": "default", "providers": []}
    resp = await bot_client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "codex"})
    assert resp.status == 403


async def test_bot_needs_mcp_too(bot_client, fake_provider):
    write_settings(**{"enable-mcp": False, "enable-bot": True})
    assert (await bot_client.get("/comfyreel/bot/chats?project=p")).status == 403


async def test_create_requires_project_and_known_provider(bot_client, fake_provider):
    assert (await bot_client.post("/comfyreel/bot/chats", json={"provider": "fake-test"})).status == 400
    assert (await bot_client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "nope"})).status == 400


async def test_other_users_cannot_see_or_touch_a_chat(bot_client, fake_provider):
    chat = await _chat(bot_client)
    alice = {"comfy-user": "alice"}
    assert (await bot_client.get(f"/comfyreel/bot/chats/{chat['id']}", headers=alice)).status == 404
    assert (await bot_client.delete(f"/comfyreel/bot/chats/{chat['id']}", headers=alice)).status == 404
    listed = await (await bot_client.get("/comfyreel/bot/chats?project=p", headers=alice)).json()
    assert listed["chats"] == []
    assert (await bot_client.get("/comfyreel/bot/chats?project=p", headers={"comfy-user": "mallory"})).status == 403


async def test_send_streams_blocks_and_titles_the_chat(bot_client, fake_provider):
    fake_provider.script = [BotEvent(t="delta", text="Hello "), BotEvent(t="delta", text="there"),
                            BotEvent(t="tool_use", name="get_canvas", input={}, id="t1"),
                            BotEvent(t="tool_result", name="get_canvas", text="{}", id="t1")]
    chat = await _chat(bot_client)
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "make a poster"})
    assert resp.status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assistant = data["messages"][-1]
    assert [b["type"] for b in assistant["blocks"]] == ["text", "tool_use", "tool_result"]
    assert assistant["blocks"][0]["text"] == "Hello there"
    assert assistant["blocks"][2]["duration_ms"] >= 0
    assert data["chat"]["title"] == "make a poster"
    assert data["chat"]["resume_token"] == "tok-1"
    assert fake_provider.last_turn.user_text == "make a poster"
    assert fake_provider.last_turn.mcp_endpoint.endswith(f"/comfyreel/mcp?bot_chat={chat['id']}")
    assert any(event == "comfyreel-bot" and data["event"] == "turn_done" for event, data in SENT)


async def test_messages_queue_while_busy_and_a_stop_keeps_the_queue(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    chat = await _chat(bot_client)
    url = f"/comfyreel/bot/chats/{chat['id']}"
    await bot_client.post(f"{url}/send", json={"text": "one"})
    second = await (await bot_client.post(f"{url}/send", json={"text": "two"})).json()
    assert second["queued"] is True
    await asyncio.sleep(0.15)
    assert (await bot_client.post(f"{url}/stop")).status == 200
    fake_provider.gate = None
    data = await wait_bot_done(bot_client, chat["id"])
    queued_id = second["user_message"]["id"]
    assert [(m["role"], m["status"]) for m in data["messages"]] == [
        ("user", "done"), ("assistant", "stopped"), ("user", "queued")]
    assert ("comfyreel-bot", {"event": "queue_held", "chat_id": chat["id"], "message_ids": [queued_id]}) in SENT
    assert not any(d.get("event") == "messages_deleted" for e, d in SENT if e == "comfyreel-bot")
    assert fake_provider.last_turn.user_text == "one"
    assert (await bot_client.post(f"{url}/queue/{queued_id}/send")).status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert [m["status"] for m in data["messages"]] == ["done", "stopped", "done", "done"]
    assert fake_provider.last_turn.user_text == "two"


async def test_a_queued_message_can_be_dropped_or_sent_now(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    chat = await _chat(bot_client)
    url = f"/comfyreel/bot/chats/{chat['id']}"
    await bot_client.post(f"{url}/send", json={"text": "one"})
    two = (await (await bot_client.post(f"{url}/send", json={"text": "two"})).json())["user_message"]
    three = (await (await bot_client.post(f"{url}/send", json={"text": "three"})).json())["user_message"]
    assert (await bot_client.delete(f"{url}/queue/{two['id']}")).status == 200
    assert (await bot_client.delete(f"{url}/queue/{two['id']}")).status == 409
    await asyncio.sleep(0.15)
    assert (await bot_client.post(f"{url}/queue/{three['id']}/send")).status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert [(m["role"], m["status"]) for m in data["messages"]] == [
        ("user", "done"), ("assistant", "stopped"), ("user", "done"), ("assistant", "done")]
    assert fake_provider.last_turn.user_text == "three"


async def test_the_sending_tab_owns_the_turn_and_its_queued_follow_up(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    chat = await _chat(bot_client)
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "one", "client_id": "tab-a"})
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "two", "client_id": "tab-b"})
    assert ACTIVE_TURNS[chat["id"]].client_id == "tab-a"
    gate, fake_provider.gate = fake_provider.gate, None
    gate.set()
    for _ in range(200):
        state = ACTIVE_TURNS.get(chat["id"])
        if state and state.client_id == "tab-b":
            break
        await asyncio.sleep(0.01)
    assert ACTIVE_TURNS[chat["id"]].client_id == "tab-b"
    await wait_bot_done(bot_client, chat["id"])


async def test_send_context_reaches_the_agent_but_not_the_bubble(bot_client, fake_provider):
    chat = await _chat(bot_client)
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "edit this", "context": "[Selected nodes: i-1]"})
    data = await wait_bot_done(bot_client, chat["id"])
    assert fake_provider.last_turn.user_text == "edit this\n\n[Selected nodes: i-1]"
    assert data["messages"][0]["blocks"] == [{"type": "text", "text": "edit this"}]


async def test_the_setter_is_a_chip_and_stays_out_of_the_title(bot_client, fake_provider):
    chat = await _chat(bot_client)
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "a revenge drama", "setter": "Script settings: Xianxia", "context": "[Script settings — genre: xianxia]"})
    data = await wait_bot_done(bot_client, chat["id"])
    assert data["messages"][0]["blocks"] == [{"type": "setter", "text": "Script settings: Xianxia"}, {"type": "text", "text": "a revenge drama"}]
    assert data["chat"]["title"] == "a revenge drama"


async def test_ask_answer_round_trip(bot_client, fake_provider):
    chat = await _chat(bot_client)
    ask = bot_asks.create_ask(chat["id"], "m", bot_asks.validate_spec(
        {"prompt": "color?", "options": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]}))
    bad = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask.id}/answer", json={"selected": ["z"]})
    assert bad.status == 422
    ok = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/asks/{ask.id}/answer", json={"selected": ["b"]})
    assert ok.status == 202
    assert (await ask.future)["selected"] == ["b"]


async def test_question_form_round_trip(bot_client, fake_provider):
    chat = await _chat(bot_client)
    spec = bot_asks.validate_spec({"prompt": "shoot plan", "questions": [
        {"id": "style", "prompt": "style?", "options": [{"id": "a", "label": "Anime"}, {"id": "r", "label": "Real"}], "required": True},
        {"prompt": "props?", "options": [{"id": "x", "label": "X"}, {"id": "y", "label": "Y"}], "max_selections": 2},
        {"prompt": "anything else?", "allow_other": True}]}, multi=True)
    assert [q["id"] for q in spec["questions"]] == ["style", "q2", "q3"]
    ask = bot_asks.create_ask(chat["id"], "m", spec)
    url = f"/comfyreel/bot/chats/{chat['id']}/asks/{ask.id}/answer"
    assert (await bot_client.post(url, json={"answers": {"q2": {"selected": ["x"]}}})).status == 422
    assert (await bot_client.post(url, json={"answers": {"style": {"selected": ["r"]}, "q3": {"selected": ["a"]}}})).status == 422
    ok = await bot_client.post(url, json={"answers": {"style": {"selected": ["r"]}, "q2": {"selected": ["x", "y"]}, "q3": {"other_text": "rain"}}})
    assert ok.status == 202
    assert (await ask.future)["answers"] == {"style": {"selected": ["r"], "other_text": ""}, "q2": {"selected": ["x", "y"], "other_text": ""},
                                             "q3": {"selected": [], "other_text": "rain"}}


def test_question_specs_reject_empty_questions():
    with pytest.raises(ValueError):
        bot_asks.validate_spec({"questions": [{"prompt": "nothing to pick"}]}, multi=True)
    with pytest.raises(ValueError):
        bot_asks.validate_spec({"questions": [{"id": "a", "prompt": "x", "allow_other": True}, {"id": "a", "prompt": "y", "allow_other": True}]}, multi=True)
    assert bot_asks.validate_spec({"prompt": "name?", "allow_other": True}, multi=True)["min_selections"] == 0


async def test_log_and_patch_message(bot_client, fake_provider):
    chat = await _chat(bot_client)
    logged = await (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/log", json={
        "text": "a cat", "blocks": [{"type": "task", "holder": "shape:x"}]})).json()
    reply = logged["messages"][1]
    patched = await bot_client.patch(f"/comfyreel/bot/chats/{chat['id']}/messages/{reply['id']}",
                                     json={"blocks": [{"type": "task", "holder": "shape:x", "srcs": ["/v"]}]})
    assert patched.status == 200
    assert chat_store.list_messages(chat["id"])[1]["blocks"][0]["srcs"] == ["/v"]
    assert chat_store.get_chat(chat["id"])["title"] == "a cat"


async def test_patch_refuses_the_streaming_message(bot_client, fake_provider):
    fake_provider.gate = asyncio.Event()
    chat = await _chat(bot_client)
    started = await (await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "x"})).json()
    resp = await bot_client.patch(f"/comfyreel/bot/chats/{chat['id']}/messages/{started['assistant_message']['id']}",
                                  json={"blocks": []})
    assert resp.status == 409
    fake_provider.gate.set()
    await wait_bot_done(bot_client, chat["id"])


async def test_refs_need_an_attachment_capable_provider(bot_client, fake_provider, monkeypatch):
    from ComfyReel.bot.providers import ProviderCaps
    monkeypatch.setattr(type(fake_provider), "capabilities", lambda self: ProviderCaps(attachments=False))
    chat = await _chat(bot_client)
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send",
                                 json={"text": "x", "refs": [{"id": "shape:a", "src": "/api/view?filename=a.png"}]})
    assert resp.status == 400
    body = await resp.json()
    assert "cannot take images" in body["error"]
    assert body["code"] == "agent_no_images" and body["params"] == {"agent": "Fake"}


async def test_audio_refs_do_not_need_image_input(bot_client, fake_provider, monkeypatch, fresh_user_dir):
    from ComfyReel.bot.providers import ProviderCaps
    monkeypatch.setattr(type(fake_provider), "capabilities", lambda self: ProviderCaps(attachments=False))
    folder = fresh_user_dir / "input" / "comfyreel"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "v.wav").write_bytes(b"RIFF")
    chat = await _chat(bot_client)
    src = "/api/view?filename=v.wav&subfolder=comfyreel&type=input"
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "use this voice", "refs": [{"src": src, "kind": "audio", "name": "v.wav"}]})
    assert resp.status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert data["messages"][0]["blocks"][0] == {"type": "audio", "url": src, "node": "", "name": "v.wav"}
    assert src in fake_provider.last_turn.user_text and fake_provider.last_turn.attachments == []


async def test_settings_validate_keys_and_types(bot_client):
    assert (await bot_client.put("/comfyreel/settings", json={"nope": 1})).status == 400
    assert (await bot_client.put("/comfyreel/settings", json={"enable-bot": "yes"})).status == 400
    saved = await (await bot_client.put("/comfyreel/settings", json={"bot-local-llm-url": "http://h/v1"})).json()
    assert saved["bot-local-llm-url"] == "http://h/v1"
    assert "ocr-engine" not in saved


async def test_status_survives_a_failing_probe(bot_client, fake_provider, monkeypatch):
    async def boom(self):
        raise OSError(448, "untrusted mount point")
    monkeypatch.setattr(type(fake_provider), "probe", boom)
    resp = await bot_client.get("/comfyreel/bot/status")
    assert resp.status == 200
    entry = next(p for p in (await resp.json())["providers"] if p["id"] == "fake-test")
    assert entry["available"] is False and "untrusted mount point" in entry["detail"]


async def test_a_chat_whose_provider_is_gone_gets_a_clear_error(bot_client, fake_provider):
    chat = await _chat(bot_client)
    chat_store.update_chat(chat["id"], provider="removed")
    for path in ("send", "branch"):
        resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/{path}", json={"text": "x", "message_id": "m"})
        assert resp.status == 400
        assert (await resp.json())["error"] == "unknown provider 'removed'"


async def test_a_failing_capabilities_call_still_ends_the_turn(bot_client, fake_provider, monkeypatch):
    def boom(self):
        raise RuntimeError("caps broke")
    chat = await _chat(bot_client)
    monkeypatch.setattr(type(fake_provider), "capabilities", boom)
    user_msg = chat_store.create_message(chat_id=chat["id"], role="user", blocks=[])
    begin_turn(chat_store.get_chat(chat["id"]), text="x", provider_text="x", attachments=[], user_msg=user_msg, client_id="")
    data = await wait_bot_done(bot_client, chat["id"])
    assert data["messages"][-1]["status"] == "error"
    assert data["messages"][-1]["blocks"][-1]["text"] == "caps broke"
    assert chat["id"] not in ACTIVE_TURNS


def test_reap_marks_unfinished_messages_aborted():
    chat = chat_store.create_chat(user="default", project="p", provider="codex")
    msg = chat_store.create_message(chat_id=chat["id"], role="assistant", blocks=[], status="streaming")
    ACTIVE_TURNS.clear()
    reap_stale_messages()
    assert chat_store.list_messages(chat["id"])[0]["status"] == "aborted"
    assert msg["status"] == "streaming"
