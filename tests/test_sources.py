from __future__ import annotations

import sqlite3

from conftest import SENT
from test_custom_actions import ALICE, WORKFLOW, action

from ComfyReel.api import source_store, workflow_store
from ComfyReel.api._common import app_path

ACTIONS = "/comfyreel/custom-actions"
WORKFLOWS = "/comfyreel/custom-workflows"
URL = "/comfyreel/sources"
PATH = "workflows/Poster.json"
OTHER = "workflows/sub/Other one.json"


async def push(client, path=PATH, graph=WORKFLOW, **kw):
    return (await (await client.put(URL, params={"path": path}, json=graph, **kw)).json())["hash"]


async def listed(client, **kw):
    return await (await client.get(URL, **kw)).json()


async def link(client, action_id="a1", path=PATH, digest="old"):
    return await client.put(f"{ACTIONS}/{action_id}", json={**action(action_id), "source": {"path": path, "hash": digest}})


async def test_the_hash_follows_the_graph_and_not_its_key_order(bot_client):
    first = await push(bot_client)
    assert SENT == [("comfyreel.sources", {})]
    assert await push(bot_client, graph=dict(reversed(WORKFLOW.items()))) == first
    assert len(SENT) == 1
    changed = {**WORKFLOW, "3": {**WORKFLOW["3"], "inputs": {"images": ["2", 0], "filename_prefix": "other"}}}
    second = await push(bot_client, graph=changed)
    assert second != first and len(SENT) == 2
    assert await listed(bot_client) == {"sources": [{"path": PATH, "hash": second}], "workflows": []}
    assert await (await bot_client.get(f"{URL}/graph", params={"path": PATH})).json() == changed
    assert (await bot_client.get(f"{URL}/graph", params={"path": OTHER})).status == 404


async def test_sources_belong_to_their_user(bot_client):
    await push(bot_client, headers=ALICE)
    assert await listed(bot_client) == {"sources": [], "workflows": []}
    assert (await bot_client.get(f"{URL}/graph", params={"path": PATH})).status == 404
    assert len((await listed(bot_client, headers=ALICE))["sources"]) == 1


async def test_a_source_goes_with_its_last_linked_item(bot_client):
    digest = await push(bot_client)
    await link(bot_client, "a1")
    await link(bot_client, "a2")
    await bot_client.put(f"{WORKFLOWS}/generate/mine.json", params={"path": PATH, "hash": digest}, json=WORKFLOW)
    assert (await listed(bot_client))["workflows"] == [{"action": "generate", "file": "mine.json", "path": PATH, "hash": digest}]
    await bot_client.put(f"{ACTIONS}/a1", json=action("a1"))
    await bot_client.delete(f"{ACTIONS}/a2")
    assert len((await listed(bot_client))["sources"]) == 1
    await bot_client.put(f"{WORKFLOWS}/generate/mine.json", json=WORKFLOW)
    assert await listed(bot_client) == {"sources": [], "workflows": []}


async def test_pushing_a_source_drops_the_ones_nothing_is_linked_to(bot_client):
    await push(bot_client, OTHER)
    await push(bot_client)
    assert [s["path"] for s in (await listed(bot_client))["sources"]] == [PATH]


async def test_moving_a_source_takes_its_links_along(bot_client):
    digest = await push(bot_client)
    await link(bot_client, "a1", digest=digest)
    await link(bot_client, "a2", OTHER)
    await bot_client.put(f"{WORKFLOWS}/cutout/mine.json", params={"path": PATH, "hash": digest}, json=WORKFLOW)
    await bot_client.put(f"{ACTIONS}/a3", json={**action("a3"), "source": {"path": PATH, "hash": digest}}, headers=ALICE)
    SENT.clear()
    assert (await bot_client.post(f"{URL}/move", json={"from": PATH, "to": "workflows/New.json"})).status == 200
    assert SENT == [("comfyreel.sources", {})]
    actions = (await (await bot_client.get(ACTIONS)).json())["actions"]
    assert [a["source"]["path"] for a in actions] == ["workflows/New.json", OTHER]
    assert await listed(bot_client) == {
        "sources": [{"path": "workflows/New.json", "hash": digest}],
        "workflows": [{"action": "cutout", "file": "mine.json", "path": "workflows/New.json", "hash": digest}],
    }
    assert (await (await bot_client.get(ACTIONS, headers=ALICE)).json())["actions"][0]["source"]["path"] == PATH


async def test_moving_onto_the_path_of_an_older_source_replaces_it():
    source_store.save_source("default", OTHER, {"1": {}})
    workflow_store.save_workflow("default", "generate", "a.json", {}, {"path": OTHER, "hash": "x"})
    digest, _ = source_store.save_source("default", PATH, WORKFLOW)
    source_store.move_source("default", PATH, OTHER)
    assert source_store.list_sources("default") == [{"path": OTHER, "hash": digest}]


async def test_bad_requests_are_rejected(bot_client):
    assert (await bot_client.put(URL, json=WORKFLOW)).status == 400
    assert (await bot_client.put(URL, params={"path": PATH}, json={})).status == 400
    assert (await bot_client.put(URL, params={"path": PATH}, json=[1])).status == 400
    assert (await bot_client.post(f"{URL}/move", json={"from": PATH})).status == 400
    assert (await bot_client.put(f"{WORKFLOWS}/generate/a.json", params={"path": PATH}, json=WORKFLOW)).status == 400
    for source in (None, PATH, {"path": PATH}, {"path": PATH, "hash": 1}, {"path": "", "hash": "x"}):
        assert (await bot_client.put(f"{ACTIONS}/a1", json={**action("a1"), "source": source})).status == 400
    assert await listed(bot_client) == {"sources": [], "workflows": []}


def test_an_older_database_gets_the_source_columns(fresh_user_dir):
    path = app_path("data.db")
    (fresh_user_dir / "user" / "__comfyreel").mkdir(parents=True)
    with sqlite3.connect(path) as conn:
        conn.execute("CREATE TABLE comfyreel_custom_workflows (user VARCHAR NOT NULL, action VARCHAR NOT NULL, file VARCHAR NOT NULL, graph TEXT NOT NULL,"
                     " created INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user, action, file))")
        conn.execute("INSERT INTO comfyreel_custom_workflows VALUES ('default', 'generate', 'old.json', '{}', 1, 1)")
    conn.close()
    assert workflow_store.list_files("default", "generate") == ["old.json"]
    assert source_store.list_workflow_links("default") == []
    workflow_store.save_workflow("default", "generate", "old.json", {}, {"path": PATH, "hash": "x"})
    assert source_store.list_workflow_links("default") == [{"action": "generate", "file": "old.json", "path": PATH, "hash": "x"}]
