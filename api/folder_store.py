import uuid
from typing import Optional

from sqlalchemy import delete, func, select, update

from . import db
from .project_store import now_ms

# scope -> (table of the items the folders hold, its column naming the built-in root an item sits in)
SCOPES = {"subjects": (db.Subject, "kind")}


def _view(f: db.Folder) -> dict:
    return {"id": f.id, "name": f.name, "root": f.root, "parent": f.parent}


def _get(s, user: str, folder_id: str) -> db.Folder:
    folder = s.get(db.Folder, (user, folder_id))
    if folder is None:
        raise LookupError(f"no folder {folder_id}")
    return folder


def list_folders(user: str, scope: str) -> list[dict]:
    with db.session() as s:
        return [_view(f) for f in s.scalars(select(db.Folder).where(db.Folder.user == user, db.Folder.scope == scope).order_by(db.Folder.pos))]


def add_folder(user: str, scope: str, name: str, root: Optional[str], parent: Optional[str]) -> dict:
    now = now_ms()
    with db.session() as s:
        if parent is not None and _get(s, user, parent).scope != scope:
            raise ValueError("the parent folder belongs to another library")
        top = s.scalar(select(func.max(db.Folder.pos)).where(db.Folder.user == user)) or 0
        folder = db.Folder(user=user, id=uuid.uuid4().hex[:12], scope=scope, root=None if parent else root, parent=parent, name=name, pos=top + 1, created=now, updated=now)
        s.add(folder)
        s.commit()
        return _view(folder)


def rename_folder(user: str, folder_id: str, name: str) -> dict:
    with db.session() as s:
        folder = _get(s, user, folder_id)
        folder.name = name
        folder.updated = now_ms()
        s.commit()
        return _view(folder)


def move_folder(user: str, folder_id: str, root: Optional[str], parent: Optional[str]) -> dict:
    with db.session() as s:
        folder = _get(s, user, folder_id)
        above = parent
        while above is not None:
            if above == folder_id:
                raise ValueError("a folder cannot move into itself")
            target = _get(s, user, above)
            if target.scope != folder.scope:
                raise ValueError("the parent folder belongs to another library")
            above = target.parent
        folder.root = None if parent else root
        folder.parent = parent
        folder.updated = now_ms()
        s.commit()
        return _view(folder)


def delete_folder(user: str, folder_id: str) -> None:
    """Deletes one folder; the folders and items in it move up to where it was."""
    with db.session() as s:
        folder = _get(s, user, folder_id)
        table, root_column = SCOPES[folder.scope]
        s.execute(update(db.Folder).where(db.Folder.user == user, db.Folder.parent == folder_id).values(parent=folder.parent, root=folder.root))
        moved = {"folder": folder.parent}
        if folder.root:
            moved[root_column] = folder.root
        s.execute(update(table).where(table.user == user, table.folder == folder_id).values(**moved))
        s.execute(delete(db.Folder).where(db.Folder.user == user, db.Folder.id == folder_id))
        s.commit()
