from __future__ import annotations

ALICE = {"comfy-user": "alice"}


def _project(name: str, *outputs: str, current: int = 0) -> dict:
    nodes = [{"id": "m-1", "type": "memo", "position": {"x": 0, "y": 0}, "data": {"outputs": ["/memo.png"]}}]
    if outputs:
        nodes.append({"id": "i-1", "type": "image", "position": {"x": 0, "y": 0}, "data": {"outputs": list(outputs), "current": current}})
    return {"name": name, "nodes": nodes, "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}}


async def _json(response):
    return await response.json()


async def _save(client, pid: str, project: dict, base: int, headers=None):
    return await client.put(f"/comfyreel/projects/{pid}", json={"project": project, "base": base}, headers=headers)


async def test_save_creates_the_project_and_derives_its_list_entry(bot_client):
    saved = await _json(await _save(bot_client, "p1", _project("One", "/a.png", "/b.png", current=1), 0))
    assert saved["rev"] == 1 and saved["name"] == "One" and saved["cover"] == "/b.png" and saved["created"] == saved["updated"]
    listed = (await _json(await bot_client.get("/comfyreel/projects")))["projects"]
    assert listed == [saved]
    stored = await _json(await bot_client.get("/comfyreel/projects/p1"))
    assert stored == {**_project("One", "/a.png", "/b.png", current=1), "rev": 1}
    assert (await bot_client.get("/comfyreel/projects/nope")).status == 404


async def test_a_stale_revision_is_rejected_with_409(bot_client):
    await _save(bot_client, "p1", _project("One"), 0)
    assert (await _json(await _save(bot_client, "p1", _project("Tab A"), 1)))["rev"] == 2
    stale = await _save(bot_client, "p1", _project("Tab B"), 1)
    assert stale.status == 409
    assert (await _json(stale))["rev"] == 2
    assert (await _json(await bot_client.get("/comfyreel/projects/p1")))["name"] == "Tab A"
    assert (await _json(await _save(bot_client, "p1", _project("Tab B merged"), 2)))["rev"] == 3


async def test_bad_save_bodies_are_rejected(bot_client):
    assert (await bot_client.put("/comfyreel/projects/p1", json={"project": _project("x")})).status == 400
    assert (await bot_client.put("/comfyreel/projects/p1", json={"project": "x", "base": 0})).status == 400
    assert (await bot_client.put("/comfyreel/projects/p1", json={"project": _project("x"), "base": True})).status == 400


async def test_the_cover_sticks_until_reset_and_custom_covers_survive_saves(bot_client):
    await _save(bot_client, "p1", _project("One"), 0)
    assert (await _json(await _save(bot_client, "p1", _project("One", "/a.png"), 1)))["cover"] == "/a.png"
    assert (await _json(await _save(bot_client, "p1", _project("One", "/b.png"), 2)))["cover"] == "/a.png"
    custom = await _json(await bot_client.patch("/comfyreel/projects/p1", json={"cover": "/mine.png"}))
    assert custom["cover"] == "/mine.png" and custom["customCover"] is True and custom["rev"] == 3
    reset = await _json(await bot_client.patch("/comfyreel/projects/p1", json={"cover": None}))
    assert reset["cover"] == "/b.png" and "customCover" not in reset


async def test_rename_bumps_the_revision_and_updates_the_content(bot_client):
    await _save(bot_client, "p1", _project("One"), 0)
    renamed = await _json(await bot_client.patch("/comfyreel/projects/p1", json={"name": "Renamed"}))
    assert renamed["name"] == "Renamed" and renamed["rev"] == 2
    assert await _json(await bot_client.get("/comfyreel/projects/p1")) == {**_project("Renamed"), "rev": 2}
    assert (await _save(bot_client, "p1", _project("Old tab"), 1)).status == 409
    assert (await bot_client.patch("/comfyreel/projects/p1", json={"name": 3})).status == 400
    assert (await bot_client.patch("/comfyreel/projects/nope", json={"name": "x"})).status == 404


async def test_trash_restore_and_delete(bot_client):
    await _save(bot_client, "p1", _project("One"), 0)
    await _save(bot_client, "p2", _project("Two"), 0)
    trashed = await _json(await bot_client.patch("/comfyreel/projects/p1", json={"trashed": True}))
    assert trashed["trashed"] > 0
    assert [p["id"] for p in (await _json(await bot_client.get("/comfyreel/projects")))["projects"]] == ["p2"]
    assert [p["id"] for p in (await _json(await bot_client.get("/comfyreel/projects?trashed=1")))["projects"]] == ["p1"]
    restored = await _json(await bot_client.patch("/comfyreel/projects/p1", json={"trashed": False}))
    assert "trashed" not in restored
    await bot_client.post("/comfyreel/projects/p1/versions", json={"project": _project("v"), "label": "a"})
    assert (await bot_client.delete("/comfyreel/projects/p1")).status == 200
    assert (await bot_client.get("/comfyreel/projects/p1")).status == 404
    assert (await _json(await bot_client.get("/comfyreel/projects/p1/versions")))["versions"] == []


async def test_duplicate_copies_content_and_custom_cover(bot_client):
    await _save(bot_client, "p1", _project("One", "/a.png"), 0)
    await bot_client.patch("/comfyreel/projects/p1", json={"cover": "/mine.png"})
    copy = await _json(await bot_client.post("/comfyreel/projects/p1/duplicate", json={"name": "One copy"}))
    assert copy["id"] != "p1" and len(copy["id"]) == 24
    assert copy["name"] == "One copy" and copy["cover"] == "/mine.png" and copy["customCover"] is True and copy["rev"] == 1
    assert await _json(await bot_client.get(f"/comfyreel/projects/{copy['id']}")) == {**_project("One copy", "/a.png"), "rev": 1}
    assert (await bot_client.post("/comfyreel/projects/nope/duplicate", json={"name": "x"})).status == 404


async def test_versions_save_list_load_and_delete(bot_client, monkeypatch):
    from ComfyReel.api import project_store
    await _save(bot_client, "p1", _project("One", "/a.png"), 0)
    clock = iter(range(1000, 10000, 1000))
    monkeypatch.setattr(project_store, "now_ms", lambda: next(clock))
    first = await _json(await bot_client.post("/comfyreel/projects/p1/versions", json={"project": _project("v1", "/a.png"), "label": "first"}))
    assert first == {"id": "1000", "created": 1000, "nodes": 2, "label": "first"}
    await bot_client.post("/comfyreel/projects/p1/versions", json={"project": _project("v2")})
    listed = (await _json(await bot_client.get("/comfyreel/projects/p1/versions")))["versions"]
    assert [v["id"] for v in listed] == ["2000", "1000"] and listed[0]["label"] == ""
    assert (await _json(await bot_client.get("/comfyreel/projects/p1/versions/1000")))["name"] == "v1"
    await bot_client.delete("/comfyreel/projects/p1/versions/1000")
    assert (await bot_client.get("/comfyreel/projects/p1/versions/1000")).status == 404
    assert (await bot_client.post("/comfyreel/projects/nope/versions", json={"project": _project("x")})).status == 404


async def test_projects_are_scoped_by_user(bot_client):
    await _save(bot_client, "p1", _project("Mine"), 0)
    assert (await _json(await bot_client.get("/comfyreel/projects", headers=ALICE)))["projects"] == []
    assert (await bot_client.get("/comfyreel/projects/p1", headers=ALICE)).status == 404
    await _save(bot_client, "p1", _project("Alice"), 0, ALICE)
    assert (await _json(await bot_client.get("/comfyreel/projects/p1")))["name"] == "Mine"


async def test_studios_save_list_and_keep_twelve_versions(bot_client, monkeypatch):
    from ComfyReel.api import studio_store
    studio = {"meta": {"id": "x", "name": "Street", "cover": "", "created": 5, "updated": 5}, "config": {"version": 1, "spec": None}}
    meta = await _json(await bot_client.put("/comfyreel/studios/s1", json=studio))
    assert meta["id"] == "s1" and meta["name"] == "Street" and meta["created"] == 5 and meta["updated"] > 5
    assert (await _json(await bot_client.get("/comfyreel/studios")))["studios"] == [meta]
    assert await _json(await bot_client.get("/comfyreel/studios/s1")) == {**studio, "meta": meta}
    clock = iter(range(1, 100))
    monkeypatch.setattr(studio_store, "now_ms", lambda: next(clock))
    for i in range(studio_store.KEEP_VERSIONS + 2):
        await bot_client.post("/comfyreel/studios/s1/versions", json={"title": f"v{i}", "settings": {}, "spec": {}})
    versions = (await _json(await bot_client.get("/comfyreel/studios/s1/versions")))["versions"]
    assert len(versions) == studio_store.KEEP_VERSIONS and versions[0] == {"title": "v13", "settings": {}, "spec": {}, "capturedAt": 14}
    assert (await bot_client.put("/comfyreel/studios/s2", json={"config": {}})).status == 400
    assert (await bot_client.post("/comfyreel/studios/nope/versions", json={"title": "x"})).status == 404
    await bot_client.delete("/comfyreel/studios/s1")
    assert (await bot_client.get("/comfyreel/studios/s1")).status == 404
    assert (await _json(await bot_client.get("/comfyreel/studios/s1/versions")))["versions"] == []
