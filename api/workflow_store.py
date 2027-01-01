import json
from typing import Optional

from sqlalchemy import delete, select

from . import db
from .db import CustomWorkflow
from .project_store import now_ms
from .source_store import drop_unused


def _where(user: str, action: str, file: str):
    return CustomWorkflow.user == user, CustomWorkflow.action == action, CustomWorkflow.file == file


def list_files(user: str, action: str) -> list[str]:
    with db.session() as s:
        return list(s.scalars(select(CustomWorkflow.file).where(CustomWorkflow.user == user, CustomWorkflow.action == action).order_by(CustomWorkflow.file)))


def get_workflow(user: str, action: str, file: str) -> Optional[str]:
    with db.session() as s:
        return s.scalars(select(CustomWorkflow.graph).where(*_where(user, action, file))).first()


def save_workflow(user: str, action: str, file: str, graph: dict, source: Optional[dict] = None) -> None:
    now = now_ms()
    with db.session() as s:
        row = s.get(CustomWorkflow, (user, action, file))
        if row is None:
            row = CustomWorkflow(user=user, action=action, file=file, created=now)
            s.add(row)
        row.graph = json.dumps(graph, ensure_ascii=False)
        row.updated = now
        row.source_path = source and source["path"]
        row.source_hash = source and source["hash"]
        drop_unused(s, user)
        s.commit()


def delete_workflow(user: str, action: str, file: str) -> bool:
    with db.session() as s:
        gone = s.execute(delete(CustomWorkflow).where(*_where(user, action, file))).rowcount > 0
        drop_unused(s, user)
        s.commit()
        return gone
