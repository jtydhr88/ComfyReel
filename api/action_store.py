import json

from sqlalchemy import delete, select

from . import db
from .db import CustomAction
from .project_store import now_ms
from .source_store import drop_unused


def list_actions(user: str) -> list[dict]:
    with db.session() as s:
        rows = s.scalars(select(CustomAction.data).where(CustomAction.user == user).order_by(CustomAction.created, CustomAction.id))
        return [json.loads(r) for r in rows]


def save_action(user: str, action: dict) -> None:
    now = now_ms()
    with db.session() as s:
        row = s.get(CustomAction, (user, action["id"]))
        if row is None:
            row = CustomAction(user=user, id=action["id"], created=now)
            s.add(row)
        row.data = json.dumps(action, ensure_ascii=False)
        row.updated = now
        drop_unused(s, user)
        s.commit()


def delete_action(user: str, action_id: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(CustomAction).where(CustomAction.user == user, CustomAction.id == action_id)).rowcount > 0
        drop_unused(s, user)
        s.commit()
        return gone
