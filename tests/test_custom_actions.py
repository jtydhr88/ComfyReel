from __future__ import annotations

from ComfyReel.api import action_store

ALICE = {"comfy-user": "alice"}
URL = "/comfyreel/custom-actions"
WORKFLOW = {
    "1": {"class_type": "LoadImage", "inputs": {"image": "a.png"}, "_meta": {"title": "Load Image"}},
    "2": {"class_type": "ImageInvert", "inputs": {"image": ["1", 0]}},
    "3": {"class_type": "SaveImage", "inputs": {"images": ["2", 0], "filename_prefix": "invert"}},
}


def action(action_id: str, name: str = "Invert") -> dict:
    return {
        "version": 1, "id": action_id, "name": name, "workflow": WORKFLOW,
        "io": {"inputs": [{"node": "1", "input": "image", "kind": "image", "label": "Picture", "key": "cio_1_image", "slot": 0, "required": True}],
               "outputs": [{"node": "3", "kind": "image", "label": "Result"}]},
        "nodes": {"1": {"class_type": "LoadImage", "title": "Load Image"}, "3": {"class_type": "SaveImage", "title": ""}},
    }


def test_store_keeps_actions_in_creation_order_and_replaces_by_id():
    action_store.save_action("default", action("b1"))
    action_store.save_action("default", action("a1"))
    action_store.save_action("default", action("b1", "Invert again"))
    assert [(a["id"], a["name"]) for a in action_store.list_actions("default")] == [("b1", "Invert again"), ("a1", "Invert")]
    assert action_store.delete_action("default", "b1")
    assert not action_store.delete_action("default", "b1")
    assert [a["id"] for a in action_store.list_actions("default")] == ["a1"]


async def test_save_list_and_delete(bot_client):
    assert await (await bot_client.get(URL)).json() == {"actions": []}
    assert await (await bot_client.put(f"{URL}/inv1", json=action("inv1"))).json() == {"id": "inv1"}
    assert await (await bot_client.get(URL)).json() == {"actions": [action("inv1")]}
    assert await (await bot_client.delete(f"{URL}/inv1")).json() == {"ok": True}
    assert await (await bot_client.get(URL)).json() == {"actions": []}


async def test_actions_belong_to_their_user(bot_client):
    await bot_client.put(f"{URL}/mine", json=action("mine"), headers=ALICE)
    assert await (await bot_client.get(URL)).json() == {"actions": []}
    assert [a["id"] for a in (await (await bot_client.get(URL, headers=ALICE)).json())["actions"]] == ["mine"]
    await bot_client.delete(f"{URL}/mine")
    assert [a["id"] for a in (await (await bot_client.get(URL, headers=ALICE)).json())["actions"]] == ["mine"]


async def test_bad_ids_and_bodies_are_rejected(bot_client):
    assert (await bot_client.put(f"{URL}/a%20b", json=action("a b"))).status == 400
    assert (await bot_client.put(f"{URL}/x1", json=action("x2"))).status == 400
    assert (await bot_client.put(f"{URL}/x1", json={**action("x1"), "version": 2})).status == 400
    assert (await bot_client.put(f"{URL}/x1", json={**action("x1"), "name": " "})).status == 400
    assert (await bot_client.put(f"{URL}/x1", json={**action("x1"), "io": {"inputs": []}})).status == 400
    assert (await bot_client.put(f"{URL}/x1", json={**action("x1"), "workflow": {}})).status == 400
    assert (await bot_client.put(f"{URL}/x1", json=[1])).status == 400
    assert await (await bot_client.get(URL)).json() == {"actions": []}
