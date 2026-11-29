from __future__ import annotations

ALICE = {"comfy-user": "alice"}


async def test_a_pref_is_empty_until_saved_and_then_replaced(bot_client):
    assert await (await bot_client.get("/comfyreel/prefs/toolbar")).json() == {"value": None}
    await bot_client.put("/comfyreel/prefs/toolbar", json={"value": {"video": {"order": ["frame"], "hidden": []}}})
    await bot_client.put("/comfyreel/prefs/voice-favs", json={"value": ["af_heart"]})
    await bot_client.put("/comfyreel/prefs/voice-favs", json={"value": ["zf_xiaobei", "af_heart"]})
    assert await (await bot_client.get("/comfyreel/prefs/toolbar")).json() == {"value": {"video": {"order": ["frame"], "hidden": []}}}
    assert await (await bot_client.get("/comfyreel/prefs/voice-favs")).json() == {"value": ["zf_xiaobei", "af_heart"]}


async def test_prefs_belong_to_their_user(bot_client):
    await bot_client.put("/comfyreel/prefs/fonts", json={"value": {"pinned": ["SimHei"], "recent": []}}, headers=ALICE)
    assert await (await bot_client.get("/comfyreel/prefs/fonts")).json() == {"value": None}
    assert (await (await bot_client.get("/comfyreel/prefs/fonts", headers=ALICE)).json())["value"]["pinned"] == ["SimHei"]


async def test_unknown_prefs_are_refused(bot_client):
    assert (await bot_client.get("/comfyreel/prefs/anything")).status == 404
    assert (await bot_client.put("/comfyreel/prefs/anything", json={"value": 1})).status == 404
    assert (await bot_client.put("/comfyreel/prefs/toolbar", data="[]", headers={"content-type": "application/json"})).status == 400


async def test_subject_views_are_kept(bot_client):
    value = {"views": ["left", "front"], "prompts": {"front": "Show the front."}}
    assert (await bot_client.put("/comfyreel/prefs/subject-views", json={"value": value})).status == 200
    assert await (await bot_client.get("/comfyreel/prefs/subject-views")).json() == {"value": value}


async def test_generation_prefs_are_kept(bot_client):
    for key, value in [("lora-favorites", ["a.safetensors"]), ("tool-workflows", {"mockup": "mine.json"}), ("tool-prompts", {"mockup": "Mine."}), ("default-resolution", "1K"), ("default-video-resolution", "480p")]:
        assert (await bot_client.put(f"/comfyreel/prefs/{key}", json={"value": value})).status == 200
        assert await (await bot_client.get(f"/comfyreel/prefs/{key}")).json() == {"value": value}
