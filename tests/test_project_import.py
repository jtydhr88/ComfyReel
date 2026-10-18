from __future__ import annotations

import json
import logging
import os
from pathlib import Path

from sqlalchemy import func, select

from ComfyReel.api import db, project_import

FIXTURES = Path(__file__).resolve().parent.parent / "src" / "canvas" / "fixtures"
REAL = sorted(FIXTURES.glob("real-[0-9][0-9].json"))


def _write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")


def _user_data(base: Path) -> Path:
    root = base / "user" / "default" / "comfyreel"
    for i, fixture in enumerate(REAL):
        _write(root / "projects" / f"p{i:02d}.json", fixture.read_text(encoding="utf-8"))
    _write(root / "projects" / "broken.json", "{not json")
    _write(root / "projects" / "listless.json", '["not", "an", "object"]')
    _write(root / "projects" / "unlisted.json", {"name": "Found on disk", "nodes": [], "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}, "rev": 7})
    index = {f"p{i:02d}": {"name": f"Project {i}", "updated": 1_700_000_000_000 + i, "created": 1_600_000_000_000, "cover": f"/c{i}.png"}
             for i in range(len(REAL))}
    index["p00"].update(customCover=True)
    index["p01"].update(trashed=1_700_000_100_000)
    index["gone0000"] = {"name": "Index only", "updated": 1_650_000_000_000, "created": 1_640_000_000_000, "cover": ""}
    _write(root / "index.json", index)
    version = (FIXTURES / "real-14-version.json").read_text(encoding="utf-8")
    _write(root / "versions" / "p00" / "1792218593540.json", version)
    _write(root / "versions" / "p00" / "1792218600000.json", version)
    _write(root / "versions" / "p00" / "index.json", [{"id": "1792218593540", "created": 1792218593548, "nodes": 20, "label": "before"}])
    _write(root / "versions" / "orphan" / "1.json", version)
    studio = {"meta": {"id": "s1", "name": "Street", "cover": "/s.png", "created": 3, "updated": 4}, "config": {"version": 1, "spec": None}}
    _write(root / "studios" / "s1.json", studio)
    _write(root / "studios" / "index.json", {"s1": {"name": "Street", "cover": "/s.png", "created": 3, "updated": 4}})
    _write(root / "studios" / "s1" / "version-10.json", {"title": "Street", "capturedAt": 10, "settings": {}, "spec": {}})
    _write(root / "studios" / "s1" / "asset.png", "png")
    return root


def _snapshot(root: Path) -> dict[str, tuple[int, float]]:
    return {str(p): (p.stat().st_size, p.stat().st_mtime) for p in root.rglob("*") if p.is_file()}


async def test_existing_json_projects_are_imported_on_first_use(bot_client, fresh_user_dir, caplog):
    root = _user_data(fresh_user_dir)
    before = _snapshot(root)
    with caplog.at_level(logging.INFO):
        listed = (await (await bot_client.get("/comfyreel/projects")).json())["projects"]
    ids = [p["id"] for p in listed]
    assert set(ids) == {f"p{i:02d}" for i in range(len(REAL))} - {"p01"} | {"gone0000", "unlisted"}
    first = next(p for p in listed if p["id"] == "p00")
    assert first == {"id": "p00", "name": "Project 0", "updated": 1_700_000_000_000, "created": 1_600_000_000_000, "cover": "/c0.png",
                     "customCover": True, "rev": first["rev"]}
    trash = (await (await bot_client.get("/comfyreel/projects?trashed=1")).json())["projects"]
    assert [p["id"] for p in trash] == ["p01"] and trash[0]["trashed"] == 1_700_000_100_000
    for i, fixture in enumerate(REAL):
        stored = await (await bot_client.get(f"/comfyreel/projects/p{i:02d}")).json()
        assert stored == json.loads(fixture.read_text(encoding="utf-8"))
    unlisted = next(p for p in listed if p["id"] == "unlisted")
    assert unlisted["name"] == "Found on disk" and unlisted["rev"] == 7
    assert unlisted["updated"] == int(os.path.getmtime(root / "projects" / "unlisted.json") * 1000)
    empty = await (await bot_client.get("/comfyreel/projects/gone0000")).json()
    assert empty == {"name": "Index only", "nodes": [], "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}}
    versions = (await (await bot_client.get("/comfyreel/projects/p00/versions")).json())["versions"]
    assert versions == [{"id": "1792218600000", "created": 1792218600000, "nodes": 20, "label": ""},
                        {"id": "1792218593540", "created": 1792218593548, "nodes": 20, "label": "before"}]
    version = await (await bot_client.get("/comfyreel/projects/p00/versions/1792218593540")).json()
    assert version == json.loads((FIXTURES / "real-14-version.json").read_text(encoding="utf-8"))
    studios = (await (await bot_client.get("/comfyreel/studios")).json())["studios"]
    assert studios == [{"id": "s1", "name": "Street", "cover": "/s.png", "created": 3, "updated": 4}]
    assert (await (await bot_client.get("/comfyreel/studios/s1/versions")).json())["versions"][0]["capturedAt"] == 10
    assert (await bot_client.get("/comfyreel/projects/broken")).status == 404
    assert _snapshot(root) == before
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert any("broken.json" in w for w in warnings) and any("listless.json" in w for w in warnings)
    assert any("missing project orphan" in w for w in warnings)
    assert any(f"{len(REAL) + 2} projects, 2 versions" in r.getMessage() and "1 studios, 1 studio versions" in r.getMessage()
               for r in caplog.records if r.levelno == logging.INFO)


async def test_import_runs_once_and_never_duplicates(bot_client, fresh_user_dir):
    root = _user_data(fresh_user_dir)
    await bot_client.get("/comfyreel/projects")
    _write(root / "projects" / "late.json", {"name": "Late", "nodes": [], "edges": []})
    listed = (await (await bot_client.get("/comfyreel/projects")).json())["projects"]
    assert "late" not in {p["id"] for p in listed}
    with db.session() as s:
        again = project_import.import_json(s, "default", str(root))
        s.commit()
        assert again["projects"] == 1 and again["versions"] == 0 and again["studios"] == 0
        assert s.scalar(select(func.count()).select_from(db.Project)) == len(REAL) + 3
        assert s.scalar(select(func.count()).select_from(db.ProjectVersion)) == 2
        assert project_import.import_json(s, "default", str(root))["projects"] == 0


async def test_imported_projects_keep_their_revision_for_conflict_checks(bot_client, fresh_user_dir):
    _user_data(fresh_user_dir)
    stored = await (await bot_client.get("/comfyreel/projects/unlisted")).json()
    stale = await bot_client.put("/comfyreel/projects/unlisted", json={"project": stored, "base": 0})
    assert stale.status == 409
    saved = await (await bot_client.put("/comfyreel/projects/unlisted", json={"project": stored, "base": 7})).json()
    assert saved["rev"] == 8


async def test_a_user_without_json_files_starts_empty(bot_client, fresh_user_dir):
    _user_data(fresh_user_dir)
    assert (await (await bot_client.get("/comfyreel/projects", headers={"comfy-user": "alice"})).json())["projects"] == []
