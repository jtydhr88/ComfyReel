import json
import logging
import os
import re
import threading
import time
from collections import Counter
from typing import Any, Optional

import folder_paths
from sqlalchemy import func, select

from . import db
from ._common import app_path
from .db import Migration, Project, ProjectVersion, Studio, StudioVersion
from .project_store import auto_cover

MIGRATION = "json-projects"
STUDIO_VERSION = re.compile(r"^version-(\d+)$")

_done: set[str] = set()
_lock = threading.Lock()
_log = logging.getLogger(__name__)


def _load(path: str, default: Any) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return default
    return data if isinstance(data, type(default)) else default


def _read(path: str) -> Optional[tuple[str, dict]]:
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        data = json.loads(text)
    except (OSError, ValueError) as e:
        _log.warning("[ComfyReel] skipping unreadable file %s: %s", path, e)
        return None
    if not isinstance(data, dict):
        _log.warning("[ComfyReel] skipping %s: not a JSON object", path)
        return None
    return text, data


def _names(folder: str) -> list[str]:
    if not os.path.isdir(folder):
        return []
    return sorted(f[:-5] for f in os.listdir(folder) if f.endswith(".json") and os.path.isfile(os.path.join(folder, f)))


def _folders(folder: str) -> list[str]:
    return sorted(f for f in os.listdir(folder) if os.path.isdir(os.path.join(folder, f))) if os.path.isdir(folder) else []


def _ms(path: str) -> int:
    return int(os.path.getmtime(path) * 1000)


def _number(value) -> Optional[int]:
    return int(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _meta(index: dict, key: str) -> dict:
    return index[key] if isinstance(index.get(key), dict) else {}


class _Import:
    def __init__(self, s, user: str, root: str):
        self.s = s
        self.user = user
        self.root = root
        self.counts: Counter = Counter()
        self.imported: list[tuple[Any, str]] = []

    def _source(self, path: str, missing: dict) -> Optional[tuple[str, dict, int]]:
        if not os.path.isfile(path):
            return json.dumps(missing, ensure_ascii=False), missing, int(time.time() * 1000)
        read = _read(path)
        if read is None:
            self.counts["skipped"] += 1
            return None
        return (*read, _ms(path))

    def _add(self, row, text: str, kind: str) -> None:
        self.s.add(row)
        self.imported.append((row, text))
        self.counts[kind] += 1

    def projects(self) -> None:
        folder = os.path.join(self.root, "projects")
        index = _load(os.path.join(self.root, "index.json"), {})
        for pid in sorted(set(_names(folder)) | set(index)):
            meta = _meta(index, pid)
            empty = {"name": str(meta.get("name") or ""), "nodes": [], "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}}
            source = self._source(os.path.join(folder, f"{pid}.json"), empty)
            target = pid or "unnamed"
            if source is None or self.s.get(Project, (self.user, target)) is not None:
                continue
            text, data, stamp = source
            updated = _number(meta.get("updated")) or stamp
            cover = meta.get("cover") if isinstance(meta.get("cover"), str) else ""
            row = Project(user=self.user, id=target, name=str(meta.get("name") or data.get("name") or target), cover=cover or auto_cover(data),
                          custom_cover=bool(meta.get("customCover")), rev=_number(data.get("rev")) or 0, data=text,
                          created=_number(meta.get("created")) or updated, updated=updated, trashed=_number(meta.get("trashed")))
            self._add(row, text, "projects")

    def versions(self) -> None:
        base = os.path.join(self.root, "versions")
        for pid in _folders(base):
            if self.s.get(Project, (self.user, pid)) is None:
                _log.warning("[ComfyReel] skipping versions of missing project %s", pid)
                continue
            folder = os.path.join(base, pid)
            entries = {e["id"]: e for e in _load(os.path.join(folder, "index.json"), []) if isinstance(e, dict) and isinstance(e.get("id"), str)}
            for vid in _names(folder):
                if vid == "index" or self._has(ProjectVersion, ProjectVersion.project == pid, ProjectVersion.id == vid):
                    continue
                path = os.path.join(folder, f"{vid}.json")
                read = _read(path)
                if read is None:
                    self.counts["skipped"] += 1
                    continue
                text, data = read
                entry = entries.get(vid, {})
                nodes = data.get("nodes")
                created = _number(entry.get("created")) or (int(vid) if vid.isdigit() else _ms(path))
                row = ProjectVersion(user=self.user, project=pid, id=vid, created=created, label=str(entry.get("label") or ""), data=text,
                                     nodes=_number(entry.get("nodes")) or (len(nodes) if isinstance(nodes, list) else 0))
                self._add(row, text, "versions")

    def studios(self) -> None:
        folder = os.path.join(self.root, "studios")
        index = _load(os.path.join(folder, "index.json"), {})
        for sid in sorted((set(_names(folder)) | set(index)) - {"index", ""}):
            source = self._source(os.path.join(folder, f"{sid}.json"), {"meta": _meta(index, sid)})
            if source is None or self.s.get(Studio, (self.user, sid)) is not None:
                continue
            text, data, stamp = source
            meta = {**_meta(index, sid), **_meta(data, "meta")}
            updated = _number(meta.get("updated")) or stamp
            row = Studio(user=self.user, id=sid, name=str(meta.get("name") or ""), cover=str(meta.get("cover") or ""), data=text,
                         created=_number(meta.get("created")) or updated, updated=updated)
            self._add(row, text, "studios")
        for sid in _folders(folder):
            if self.s.get(Studio, (self.user, sid)) is None:
                continue
            for name in _names(os.path.join(folder, sid)):
                m = STUDIO_VERSION.match(name)
                if not m or self._has(StudioVersion, StudioVersion.studio == sid, StudioVersion.captured_at == int(m[1])):
                    continue
                read = _read(os.path.join(folder, sid, f"{name}.json"))
                if read is None:
                    self.counts["skipped"] += 1
                    continue
                row = StudioVersion(user=self.user, studio=sid, captured_at=int(m[1]), data=read[0])
                self._add(row, read[0], "studio versions")

    def _has(self, model, *where) -> bool:
        return bool(self.s.scalar(select(func.count()).select_from(model).where(model.user == self.user, *where)))

    def _total(self, model) -> int:
        return self.s.scalar(select(func.count()).select_from(model).where(model.user == self.user))

    def run(self) -> None:
        models = (Project, ProjectVersion, Studio, StudioVersion)
        before = {m: self._total(m) for m in models}
        self.projects()
        self.s.flush()
        self.versions()
        self.studios()
        self.s.flush()
        added = Counter(type(row) for row, _ in self.imported)
        for m in models:
            if self._total(m) != before[m] + added[m]:
                raise RuntimeError(f"{m.__tablename__}: expected {before[m] + added[m]} rows after import, found {self._total(m)}")
        for row, text in self.imported:
            self.s.expire(row)
            if json.loads(row.data) != json.loads(text):
                raise RuntimeError(f"an imported {type(row).__tablename__} row does not match its file")


def import_json(s, user: str, root: str) -> Counter:
    job = _Import(s, user, root)
    job.run()
    return job.counts


def ensure_imported(user: str) -> None:
    key = f"{app_path('data.db')}|{user}"
    if key in _done:
        return
    with _lock:
        if key in _done:
            return
        with db.session() as s:
            if s.get(Migration, (user, MIGRATION)) is None:
                root = folder_paths.get_public_user_directory(user)
                counts = import_json(s, user, os.path.join(root, "comfyreel")) if root else Counter()
                s.add(Migration(user=user, name=MIGRATION, done_at=time.time()))
                s.commit()
                if +counts:
                    _log.info("[ComfyReel] imported JSON files of user %s into the database: %s", user,
                              ", ".join(f"{n} {k}" for k, n in counts.items()))
        _done.add(key)
