from sqlalchemy import delete, func, select, update

from . import db
from .db import HistoryEntry

MAX = 3000
TEXT = ("name", "prompt", "project", "node")


def _entry(row: HistoryEntry) -> dict:
    entry = {"src": row.src, "kind": row.kind, "name": row.name, "prompt": row.prompt, "project": row.project, "node": row.node, "created": row.created}
    if row.rating is not None:
        entry["rating"] = row.rating
    return entry


def list_history(user: str) -> list[dict]:
    with db.session() as s:
        rows = s.scalars(select(HistoryEntry).where(HistoryEntry.user == user, HistoryEntry.removed.is_(False)).order_by(HistoryEntry.pos.desc()))
        return [_entry(r) for r in rows]


def add_history(user: str, items: list[dict], at_end: bool) -> None:
    """Records new outputs on top, or backfills older ones at the bottom unless their src is already known."""
    with db.session() as s:
        mine = HistoryEntry.user == user
        if at_end:
            known = set(s.scalars(select(HistoryEntry.src).where(mine, HistoryEntry.src.in_([i["src"] for i in items]))))
            items = [i for i in items if i["src"] not in known]
            low = s.scalar(select(func.min(HistoryEntry.pos)).where(mine)) or 0
            positions = [low - n for n in range(1, len(items) + 1)]
        else:
            top = s.scalar(select(func.max(HistoryEntry.pos)).where(mine)) or 0
            positions = [top + len(items) - n for n in range(len(items))]
        for item, pos in zip(items, positions):
            s.add(HistoryEntry(user=user, pos=pos, src=item["src"], kind=item["kind"], created=item["created"],
                               rating=item.get("rating"), **{k: item.get(k) or "" for k in TEXT}))
        s.flush()
        keep = select(HistoryEntry.seq).where(mine).order_by(HistoryEntry.pos.desc()).limit(MAX)
        s.execute(delete(HistoryEntry).where(mine, HistoryEntry.seq.not_in(keep)))
        s.commit()


def mark_history(user: str, srcs: list[str], fields: dict) -> None:
    with db.session() as s:
        s.execute(update(HistoryEntry).where(HistoryEntry.user == user, HistoryEntry.src.in_(srcs)).values(**fields))
        s.commit()
