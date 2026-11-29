from __future__ import annotations

import pytest
from conftest import wait_bot_done

from ComfyReel.api import skill_store, skills


def _user_skill(base, sid, text, user="default"):
    skill_store.save_skill(user, sid, False, {"SKILL.md": text})


async def _chat(client):
    return (await (await client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-test"})).json())["chat"]


def test_parse_reads_frontmatter_and_body():
    meta, body = skills.parse("---\nname: Beat cut\nname_zh: 卡点\n---\n\n# Steps\n1. go\n")
    assert meta == {"name": "Beat cut", "name_zh": "卡点"}
    assert body == "# Steps\n1. go"
    assert skills.parse("plain text") == ({}, "plain text")


def test_every_builtin_skill_has_names_descriptions_and_a_body():
    files = sorted(skills.BUILTIN_DIR.glob("*.md"))
    assert len(files) >= 6
    for path in files:
        meta, body = skills.parse(path.read_text(encoding="utf-8"))
        assert {"name", "name_zh", "description", "description_zh"} <= meta.keys(), path.name
        assert len(body) > 400, path.name


def test_read_skill_resolves_builtin_and_user(fresh_user_dir):
    assert skills.read_skill("default", "builtin:beat-sync-montage")["name"]
    _user_skill(fresh_user_dir, "abc", "---\nname: Mine\n---\nDo it my way.")
    assert skills.read_skill("default", "user:abc") == {"id": "user:abc", "name": "Mine", "body": "Do it my way."}


def test_read_skill_joins_a_folder_skill_with_its_extra_files(fresh_user_dir):
    skill_store.save_skill("default", "kit", True, {
        "SKILL.md": "---\nname: Kit\n---\nMain steps.", "refs/style.md": "Warm light.\n", "a.md": "Shot list.", "notes.txt": "ignored"})
    assert skills.read_skill("default", "user:kit") == {
        "id": "user:kit", "name": "Kit",
        "body": "Main steps.\n\n--- File: a.md ---\nShot list.\n\n--- File: refs/style.md ---\nWarm light."}


async def test_skills_are_saved_listed_and_deleted_per_user(bot_client):
    single = {"folder": False, "files": {"SKILL.md": "---\nname: One\n---\nbody"}}
    kit = {"folder": True, "files": {"SKILL.md": "---\nname: Kit\n---\nsteps", "refs/look.md": "warm"}}
    assert await (await bot_client.put("/comfyreel/skills/one", json=single)).json() == {"id": "one", **single}
    await bot_client.put("/comfyreel/skills/kit", json=kit)
    await bot_client.put("/comfyreel/skills/kit", json={"folder": True, "files": {"SKILL.md": "---\nname: Kit 2\n---\nsteps"}})
    listed = (await (await bot_client.get("/comfyreel/skills")).json())["skills"]
    assert [(s["id"], s["folder"], sorted(s["files"])) for s in listed] == [("one", False, ["SKILL.md"]), ("kit", True, ["SKILL.md"])]
    assert skills.read_skill("default", "user:kit")["name"] == "Kit 2"
    assert (await (await bot_client.get("/comfyreel/skills", headers={"comfy-user": "alice"})).json())["skills"] == []
    await bot_client.delete("/comfyreel/skills/one")
    with pytest.raises(ValueError):
        skills.read_skill("default", "user:one")


@pytest.mark.parametrize("body", [
    {"files": {}},
    {"files": {"SKILL.md": 3}},
    {"folder": True, "files": {"SKILL.md": "x", "../up.md": "x"}},
    {"folder": False, "files": {"SKILL.md": "x", "b.md": "y"}},
])
async def test_bad_skill_bodies_are_rejected(bot_client, body):
    assert (await bot_client.put("/comfyreel/skills/x", json=body)).status == 400


def test_skill_creator_is_a_hidden_builtin_that_asks_for_a_draft_block():
    skill = skills.read_skill("default", "builtin:skill-creator")
    meta, _ = skills.parse((skills.BUILTIN_DIR / "skill-creator.md").read_text(encoding="utf-8"))
    assert meta["kind"] == "creator"
    assert "~~~skill" in skill["body"] and "updates" in skill["body"]


@pytest.mark.parametrize("ref", ["user:../../secret", "user:", "disk:abc", "builtin:..\\x", "abc"])
def test_read_skill_rejects_bad_ids(fresh_user_dir, ref):
    with pytest.raises(ValueError):
        skills.read_skill("default", ref)


def test_user_skills_are_per_user(fresh_user_dir):
    _user_skill(fresh_user_dir, "abc", "---\nname: Mine\n---\nbody", user="alice")
    with pytest.raises(ValueError):
        skills.read_skill("default", "user:abc")


async def test_send_injects_the_skill_but_shows_only_its_name(bot_client, fake_provider, fresh_user_dir):
    _user_skill(fresh_user_dir, "abc", "---\nname: Mine\n---\nStep one: read the canvas.")
    chat = await _chat(bot_client)
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send",
                                 json={"text": "make a trailer", "skill": "user:abc", "context": "[mode]"})
    assert resp.status == 200
    data = await wait_bot_done(bot_client, chat["id"])
    assert fake_provider.last_turn.user_text == (
        'make a trailer\n\n[Skill "Mine": follow this playbook for the request above]\n'
        "Step one: read the canvas.\n[End of skill]\n[mode]")
    assert data["messages"][0]["blocks"] == [{"type": "skill", "id": "user:abc", "name": "Mine"},
                                             {"type": "text", "text": "make a trailer"}]


async def test_send_with_an_unknown_skill_fails(bot_client, fake_provider):
    chat = await _chat(bot_client)
    resp = await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "x", "skill": "user:nope"})
    assert resp.status == 400
