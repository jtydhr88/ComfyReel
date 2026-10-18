import json
import re
import secrets
import time
from typing import Optional

from sqlalchemy import delete, select

from . import db
from .db import Project, ProjectVersion

MEDIA_URL = re.compile(r"^(https?:|/)")


class Conflict(Exception):
    def __init__(self, rev: int):
        super().__init__(f"project changed elsewhere (revision {rev})")
        self.rev = rev


def now_ms() -> int:
    return int(time.time() * 1000)


def new_id() -> str:
    return secrets.token_hex(12)


def auto_cover(project: dict) -> str:
    for node in project.get("nodes") or []:
        if not isinstance(node, dict) or node.get("type") not in ("image", "video"):
            continue
        data = node.get("data") if isinstance(node.get("data"), dict) else {}
        outputs = data.get("outputs") if isinstance(data.get("outputs"), list) else []
        current = data.get("current")
        shown = outputs[current] if isinstance(current, int) and 0 <= current < len(outputs) else None
        src = shown if shown is not None else next(iter(outputs), None)
        if isinstance(src, str) and MEDIA_URL.match(src):
            return src
    return ""


def _entry(row: Project) -> dict:
    entry = {"id": row.id, "name": row.name, "updated": row.updated, "created": row.created, "cover": row.cover, "rev": row.rev}
    if row.trashed is not None:
        entry["trashed"] = row.trashed
    if row.custom_cover:
        entry["customCover"] = True
    return entry


def _write(row: Project, project: dict) -> None:
    project["rev"] = row.rev
    row.data = json.dumps(project, ensure_ascii=False)
    row.name = str(project.get("name") or "")


def list_projects(user: str, trashed: bool) -> list[dict]:
    query = select(Project).where(Project.user == user)
    query = query.where(Project.trashed.is_not(None) if trashed else Project.trashed.is_(None))
    with db.session() as s:
        rows = s.scalars(query.order_by(Project.trashed.desc() if trashed else Project.updated.desc()))
        return [_entry(r) for r in rows]


def get_project(user: str, project_id: str) -> Optional[str]:
    with db.session() as s:
        row = s.get(Project, (user, project_id))
        return row.data if row else None


def save_project(user: str, project_id: str, project: dict, base: int) -> dict:
    now = now_ms()
    with db.session() as s:
        row = s.get(Project, (user, project_id))
        if row is not None and row.rev != base:
            raise Conflict(row.rev)
        if row is None:
            row = Project(user=user, id=project_id, cover="", custom_cover=False, rev=base, created=now)
            s.add(row)
        row.rev += 1
        _write(row, project)
        row.cover = row.cover or auto_cover(project)
        row.updated = now
        s.commit()
        return _entry(row)


def update_project(user: str, project_id: str, fields: dict) -> Optional[dict]:
    with db.session() as s:
        row = s.get(Project, (user, project_id))
        if row is None:
            return None
        if "name" in fields:
            project = json.loads(row.data)
            project["name"] = fields["name"]
            row.rev += 1
            _write(row, project)
            row.updated = now_ms()
        if "cover" in fields:
            row.custom_cover = fields["cover"] is not None
            row.cover = fields["cover"] if row.custom_cover else auto_cover(json.loads(row.data))
        if "trashed" in fields:
            row.trashed = now_ms() if fields["trashed"] else None
        s.commit()
        return _entry(row)


def delete_project(user: str, project_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(Project).where(Project.user == user, Project.id == project_id)).rowcount > 0
        s.commit()
        return gone


def duplicate_project(user: str, project_id: str, name: str) -> Optional[dict]:
    now = now_ms()
    with db.session() as s:
        row = s.get(Project, (user, project_id))
        if row is None:
            return None
        project = {**json.loads(row.data), "name": name}
        copy = Project(user=user, id=new_id(), custom_cover=row.custom_cover, rev=1, created=now, updated=now)
        _write(copy, project)
        copy.cover = row.cover if row.custom_cover else auto_cover(project)
        s.add(copy)
        s.commit()
        return _entry(copy)


def _version(row: ProjectVersion) -> dict:
    return {"id": row.id, "created": row.created, "nodes": row.nodes, "label": row.label}


def list_versions(user: str, project_id: str) -> list[dict]:
    with db.session() as s:
        rows = s.scalars(select(ProjectVersion).where(ProjectVersion.user == user, ProjectVersion.project == project_id)
                         .order_by(ProjectVersion.created.desc(), ProjectVersion.seq.desc()))
        return [_version(r) for r in rows]


def save_version(user: str, project_id: str, project: dict, label: str) -> Optional[dict]:
    now = now_ms()
    with db.session() as s:
        if s.get(Project, (user, project_id)) is None:
            return None
        nodes = project.get("nodes")
        row = ProjectVersion(user=user, project=project_id, id=str(now), created=now, nodes=len(nodes) if isinstance(nodes, list) else 0,
                             label=label, data=json.dumps(project, ensure_ascii=False))
        s.add(row)
        s.commit()
        return _version(row)


def _version_query(user: str, project_id: str, version_id: str):
    return ProjectVersion.user == user, ProjectVersion.project == project_id, ProjectVersion.id == version_id


def get_version(user: str, project_id: str, version_id: str) -> Optional[str]:
    with db.session() as s:
        return s.scalars(select(ProjectVersion.data).where(*_version_query(user, project_id, version_id))).first()


def delete_version(user: str, project_id: str, version_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(ProjectVersion).where(*_version_query(user, project_id, version_id))).rowcount > 0
        s.commit()
        return gone
