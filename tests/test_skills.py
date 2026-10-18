from __future__ import annotations

import pytest
from conftest import wait_bot_done

from ComfyReel.api import skills


def _user_skill(base, sid, text, user="default"):
    folder = base / "user" / user / "comfyreel" / "skills"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{sid}.md").write_text(text, encoding="utf-8")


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
    folder = fresh_user_dir / "user" / "default" / "comfyreel" / "skills" / "kit"
    (folder / "refs").mkdir(parents=True)
    (folder / "SKILL.md").write_text("---\nname: Kit\n---\nMain steps.", encoding="utf-8")
    (folder / "refs" / "style.md").write_text("Warm light.\n", encoding="utf-8")
    (folder / "a.md").write_text("Shot list.", encoding="utf-8")
    (folder / "notes.txt").write_text("ignored", encoding="utf-8")
    assert skills.read_skill("default", "user:kit") == {
        "id": "user:kit", "name": "Kit",
        "body": "Main steps.\n\n--- File: a.md ---\nShot list.\n\n--- File: refs/style.md ---\nWarm light."}


def test_folder_skill_wins_over_a_stale_single_file(fresh_user_dir):
    _user_skill(fresh_user_dir, "kit", "---\nname: Old\n---\nold")
    folder = fresh_user_dir / "user" / "default" / "comfyreel" / "skills" / "kit"
    folder.mkdir()
    (folder / "SKILL.md").write_text("---\nname: New\n---\nnew", encoding="utf-8")
    assert skills.read_skill("default", "user:kit")["name"] == "New"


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
