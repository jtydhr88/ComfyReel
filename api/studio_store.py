import json
from typing import Optional

from sqlalchemy import delete, select

from . import db
from .db import Studio, StudioVersion
from .project_store import now_ms

KEEP_VERSIONS = 12


def _meta(row: Studio) -> dict:
    return {"id": row.id, "name": row.name, "cover": row.cover, "created": row.created, "updated": row.updated}


def list_studios(user: str) -> list[dict]:
    with db.session() as s:
        return [_meta(r) for r in s.scalars(select(Studio).where(Studio.user == user).order_by(Studio.updated.desc()))]


def get_studio(user: str, studio_id: str) -> Optional[str]:
    with db.session() as s:
        row = s.get(Studio, (user, studio_id))
        return row.data if row else None


def save_studio(user: str, studio_id: str, studio: dict) -> dict:
    with db.session() as s:
        row = s.get(Studio, (user, studio_id))
        if row is None:
            row = Studio(user=user, id=studio_id)
            s.add(row)
        row.updated = now_ms()
        meta = studio["meta"] = {**studio["meta"], "id": studio_id, "updated": row.updated}
        row.name = str(meta.get("name") or "")
        row.cover = str(meta.get("cover") or "")
        row.created = meta["created"] if isinstance(meta.get("created"), int) else row.updated
        row.data = json.dumps(studio, ensure_ascii=False)
        s.commit()
        return _meta(row)


def delete_studio(user: str, studio_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(Studio).where(Studio.user == user, Studio.id == studio_id)).rowcount > 0
        s.commit()
        return gone


def list_versions(user: str, studio_id: str) -> list[dict]:
    with db.session() as s:
        rows = s.scalars(select(StudioVersion.data).where(StudioVersion.user == user, StudioVersion.studio == studio_id)
                         .order_by(StudioVersion.captured_at.desc(), StudioVersion.seq.desc()))
        return [json.loads(r) for r in rows]


def save_version(user: str, studio_id: str, version: dict) -> Optional[dict]:
    with db.session() as s:
        if s.get(Studio, (user, studio_id)) is None:
            return None
        version = {**version, "capturedAt": now_ms()}
        s.add(StudioVersion(user=user, studio=studio_id, captured_at=version["capturedAt"], data=json.dumps(version, ensure_ascii=False)))
        s.flush()
        old = s.scalars(select(StudioVersion.seq).where(StudioVersion.user == user, StudioVersion.studio == studio_id)
                        .order_by(StudioVersion.captured_at.desc(), StudioVersion.seq.desc()).offset(KEEP_VERSIONS)).all()
        if old:
            s.execute(delete(StudioVersion).where(StudioVersion.seq.in_(old)))
        s.commit()
        return version
