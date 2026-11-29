from __future__ import annotations

ALICE = {"comfy-user": "alice"}
GRAPH = {"1": {"class_type": "CLIPTextEncode", "inputs": {"text": ""}, "_meta": {"title": "@prompt"}}}
URL = "/comfyreel/custom-workflows"


async def test_save_list_read_and_delete(bot_client):
    assert await (await bot_client.get(f"{URL}/generate")).json() == {"files": []}
    assert await (await bot_client.put(f"{URL}/generate/b.json", json=GRAPH)).json() == {"file": "b.json"}
    await bot_client.put(f"{URL}/generate/a.json", json={})
    await bot_client.put(f"{URL}/edit/c.json", json={})
    await bot_client.put(f"{URL}/generate/a.json", json=GRAPH)
    assert await (await bot_client.get(f"{URL}/generate")).json() == {"files": ["a.json", "b.json"]}
    assert await (await bot_client.get(f"{URL}/generate/a.json")).json() == GRAPH
    assert (await bot_client.get(f"{URL}/edit/a.json")).status == 404
    await bot_client.delete(f"{URL}/generate/a.json")
    assert await (await bot_client.get(f"{URL}/generate")).json() == {"files": ["b.json"]}


async def test_workflows_belong_to_their_user(bot_client):
    await bot_client.put(f"{URL}/generate/mine.json", json=GRAPH, headers=ALICE)
    assert await (await bot_client.get(f"{URL}/generate")).json() == {"files": []}
    assert (await bot_client.get(f"{URL}/generate/mine.json")).status == 404
    assert await (await bot_client.get(f"{URL}/generate", headers=ALICE)).json() == {"files": ["mine.json"]}


async def test_bad_names_and_bodies_are_rejected(bot_client):
    assert (await bot_client.put(f"{URL}/generate/x.txt", json=GRAPH)).status == 400
    assert (await bot_client.put(f"{URL}/gen%20erate/x.json", json=GRAPH)).status == 400
    assert (await bot_client.put(f"{URL}/generate/x.json", json=[1])).status == 400
