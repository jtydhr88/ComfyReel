from sqlalchemy import delete, literal_column, select

from . import db
from .db import Voice
from .project_store import new_id, now_ms

META = ("lang", "gender", "desc")


def _entry(row: Voice) -> dict:
    entry = {"id": row.id, "name": row.name, "audio": row.audio}
    entry.update({k: getattr(row, k) for k in META if getattr(row, k) is not None})
    if row.designed:
        entry["designed"] = True
    return entry


def list_voices(user: str) -> list[dict]:
    with db.session() as s:
        rows = s.scalars(select(Voice).where(Voice.user == user).order_by(Voice.created.desc(), literal_column("rowid").desc()))
        return [_entry(r) for r in rows]


def add_voice(user: str, fields: dict) -> dict:
    now = now_ms()
    with db.session() as s:
        row = Voice(user=user, id=new_id(), created=now, updated=now, **fields)
        s.add(row)
        s.commit()
        return _entry(row)


def rename_voice(user: str, voice_id: str, name: str) -> dict | None:
    with db.session() as s:
        row = s.get(Voice, (user, voice_id))
        if row is None:
            return None
        row.name, row.updated = name, now_ms()
        s.commit()
        return _entry(row)


def delete_voice(user: str, voice_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(Voice).where(Voice.user == user, Voice.id == voice_id)).rowcount > 0
        s.commit()
        return gone
