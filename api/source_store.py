import hashlib
import json
from typing import Optional

from sqlalchemy import delete, func, select, union, update
from sqlalchemy.orm import Session

from . import db
from .db import CustomAction, CustomWorkflow, WorkflowSource
from .project_store import now_ms

_ACTION_PATH = func.json_extract(CustomAction.data, "$.source.path")


def list_sources(user: str) -> list[dict]:
    with db.session() as s:
        rows = s.execute(select(WorkflowSource.path, WorkflowSource.hash).where(WorkflowSource.user == user).order_by(WorkflowSource.path))
        return [{"path": path, "hash": digest} for path, digest in rows]


def list_workflow_links(user: str) -> list[dict]:
    w = CustomWorkflow
    with db.session() as s:
        rows = s.execute(select(w.action, w.file, w.source_path, w.source_hash).where(w.user == user, w.source_path.is_not(None)).order_by(w.action, w.file))
        return [{"action": action, "file": file, "path": path, "hash": digest} for action, file, path, digest in rows]


def get_graph(user: str, path: str) -> Optional[str]:
    with db.session() as s:
        return s.scalars(select(WorkflowSource.graph).where(WorkflowSource.user == user, WorkflowSource.path == path)).first()


def save_source(user: str, path: str, graph: dict) -> tuple[str, bool]:
    digest = hashlib.sha256(json.dumps(graph, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    with db.session() as s:
        row = s.get(WorkflowSource, (user, path))
        changed = row is None or row.hash != digest
        if changed:
            s.merge(WorkflowSource(user=user, path=path, graph=json.dumps(graph, ensure_ascii=False), hash=digest, updated=now_ms()))
        drop_unused(s, user, keep=path)
        s.commit()
        return digest, changed


def move_source(user: str, old: str, new: str) -> None:
    now = now_ms()
    with db.session() as s:
        row = s.get(WorkflowSource, (user, old))
        if row is not None:
            s.merge(WorkflowSource(user=user, path=new, graph=row.graph, hash=row.hash, updated=now))
            s.delete(row)
        for action in s.scalars(select(CustomAction).where(CustomAction.user == user, _ACTION_PATH == old)):
            data = json.loads(action.data)
            data["source"]["path"] = new
            action.data = json.dumps(data, ensure_ascii=False)
            action.updated = now
        s.execute(update(CustomWorkflow).where(CustomWorkflow.user == user, CustomWorkflow.source_path == old).values(source_path=new, updated=now))
        s.commit()


def drop_unused(s: Session, user: str, keep: str = "") -> None:
    s.flush()
    used = union(
        select(_ACTION_PATH).where(CustomAction.user == user, _ACTION_PATH.is_not(None)),
        select(CustomWorkflow.source_path).where(CustomWorkflow.user == user, CustomWorkflow.source_path.is_not(None)),
    )
    s.execute(delete(WorkflowSource).where(WorkflowSource.user == user, WorkflowSource.path != keep, WorkflowSource.path.not_in(used)))
