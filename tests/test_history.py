from __future__ import annotations

from ComfyReel.api import history_store


def _e(src: str, created: int = 1, **extra) -> dict:
    return {"src": src, "kind": "image", "name": "", "prompt": "p", "project": "p1", "node": "i-1", "created": created, **extra}


async def _entries(response):
    return [e["src"] for e in (await response.json())["entries"]]


async def test_records_go_on_top_and_backfill_goes_below_without_repeats(bot_client):
    assert await _entries(await bot_client.post("/comfyreel/history", json={"items": [_e("/a.png")]})) == ["/a.png"]
    assert await _entries(await bot_client.post("/comfyreel/history", json={"items": [_e("/b.png"), _e("/c.png")]})) == ["/b.png", "/c.png", "/a.png"]
    backfilled = await bot_client.post("/comfyreel/history", json={"items": [_e("/a.png"), _e("/old.png")], "at": "end"})
    assert await _entries(backfilled) == ["/b.png", "/c.png", "/a.png", "/old.png"]
    listed = (await (await bot_client.get("/comfyreel/history")).json())["entries"]
    assert listed[0] == _e("/b.png")


async def test_rating_and_removal(bot_client):
    await bot_client.post("/comfyreel/history", json={"items": [_e("/a.png"), _e("/b.png")]})
    rated = (await (await bot_client.patch("/comfyreel/history", json={"srcs": ["/a.png"], "rating": 4})).json())["entries"]
    assert rated[0]["rating"] == 4 and "rating" not in rated[1]
    assert await _entries(await bot_client.patch("/comfyreel/history", json={"srcs": ["/a.png"], "removed": True})) == ["/b.png"]
    again = await bot_client.post("/comfyreel/history", json={"items": [_e("/a.png")], "at": "end"})
    assert await _entries(again) == ["/b.png"]


async def test_history_keeps_the_newest_entries(bot_client, monkeypatch):
    monkeypatch.setattr(history_store, "MAX", 3)
    for n in range(5):
        await bot_client.post("/comfyreel/history", json={"items": [_e(f"/{n}.png")]})
    assert [e["src"] for e in history_store.list_history("default")] == ["/4.png", "/3.png", "/2.png"]
    assert history_store.list_history("alice") == []


async def test_bad_history_bodies_are_rejected(bot_client):
    assert (await bot_client.post("/comfyreel/history", json={"items": [{"src": "/a.png"}]})).status == 400
    assert (await bot_client.post("/comfyreel/history", json={"items": "x"})).status == 400
    assert (await bot_client.patch("/comfyreel/history", json={"srcs": ["/a.png"]})).status == 400
    assert (await bot_client.patch("/comfyreel/history", json={"srcs": "/a.png", "rating": 1})).status == 400
