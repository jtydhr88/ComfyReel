import asyncio

import pytest

from ComfyReel.api.mcp_commands import PageGone
from ComfyReel.api.mcp_tools import canvas
from ComfyReel.api.mcp_tools._context import BOT_CHAT_ID, PROJECT


@pytest.fixture
def page(monkeypatch):
    state = {"open": False, "sent": [], "gone_once": False, "notes": 0}

    async def submit(action, args, project, timeout, client="", chat=""):
        state["sent"].append((action, chat))
        if state["gone_once"]:
            state["gone_once"] = False
            state["open"] = False
            raise PageGone("closed")
        return {"ok": action}

    monkeypatch.setattr(canvas, "submit_command", submit)
    monkeypatch.setattr(canvas, "owner", lambda project, client: "sid" if state["open"] else None)
    monkeypatch.setattr(canvas, "_note_waiting_for_page", lambda: state.__setitem__("notes", state["notes"] + 1))
    monkeypatch.setattr(canvas, "PAGE_POLL_S", 0.01)
    PROJECT.set("p")
    return state


async def test_an_agent_turn_waits_for_the_page_to_come_back(page):
    BOT_CHAT_ID.set("chat1")
    pending = asyncio.ensure_future(canvas._submit("wait_nodes", {}, 5))
    await asyncio.sleep(0.05)
    assert not pending.done() and page["notes"] == 1
    page["open"] = True
    assert await pending == {"ok": "wait_nodes"}
    assert page["sent"] == [("wait_nodes", "chat1")]


async def test_a_wait_whose_page_closed_is_sent_again_but_a_change_is_not(page):
    BOT_CHAT_ID.set("chat1")
    page["open"], page["gone_once"] = True, True
    pending = asyncio.ensure_future(canvas._submit("wait_nodes", {}, 5))
    await asyncio.sleep(0.05)
    page["open"] = True
    assert await pending == {"ok": "wait_nodes"}
    page["gone_once"] = True
    with pytest.raises(PageGone):
        await canvas._submit("apply_tool", {}, 5)


async def test_outside_an_agent_turn_a_missing_page_fails_at_once(page, monkeypatch):
    BOT_CHAT_ID.set("")
    assert await canvas._submit("get_canvas", {}, 5) == {"ok": "get_canvas"}
    assert page["sent"] == [("get_canvas", "")]
