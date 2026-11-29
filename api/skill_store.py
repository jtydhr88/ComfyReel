import json
from typing import Optional

from sqlalchemy import delete, select

from . import db
from .db import Skill
from .project_store import now_ms


def _entry(row: Skill) -> dict:
    return {"id": row.id, "folder": row.folder, "files": json.loads(row.files)}


def list_skills(user: str) -> list[dict]:
    with db.session() as s:
        return [_entry(r) for r in s.scalars(select(Skill).where(Skill.user == user).order_by(Skill.created))]


def get_skill(user: str, skill_id: str) -> Optional[dict]:
    with db.session() as s:
        row = s.get(Skill, (user, skill_id))
        return _entry(row) if row else None


def save_skill(user: str, skill_id: str, folder: bool, files: dict[str, str]) -> dict:
    now = now_ms()
    with db.session() as s:
        row = s.get(Skill, (user, skill_id))
        if row is None:
            row = Skill(user=user, id=skill_id, created=now)
            s.add(row)
        row.folder = folder
        row.files = json.dumps(files, ensure_ascii=False)
        row.updated = now
        s.commit()
        return _entry(row)


def delete_skill(user: str, skill_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(Skill).where(Skill.user == user, Skill.id == skill_id)).rowcount > 0
        s.commit()
        return gone
