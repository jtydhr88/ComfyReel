import re
from pathlib import Path

import folder_paths

BUILTIN_DIR = Path(__file__).resolve().parent.parent / "skills"
PRIMARY = "SKILL.md"
_ID = re.compile(r"^[\w-]{1,64}$")


def parse(text: str) -> tuple[dict, str]:
    meta = {}
    if text.startswith("---"):
        head, sep, rest = text[3:].partition("\n---")
        if sep:
            for line in head.splitlines():
                key, colon, value = line.partition(":")
                if colon:
                    meta[key.strip()] = value.strip()
            text = rest.partition("\n")[2]
    return meta, text.strip()


def _root(user: str, ref: str) -> tuple[Path, str]:
    source, _, sid = ref.partition(":")
    if not _ID.match(sid):
        raise ValueError(f"bad skill id {ref!r}")
    if source == "builtin":
        return BUILTIN_DIR, sid
    if source == "user":
        return Path(folder_paths.get_public_user_directory(user)) / "comfyreel" / "skills", sid
    raise ValueError(f"bad skill id {ref!r}")


def _read(root: Path, sid: str) -> tuple[dict, str]:
    folder = root / sid
    if not (folder / PRIMARY).is_file():
        return parse((root / f"{sid}.md").read_text(encoding="utf-8"))
    meta, body = parse((folder / PRIMARY).read_text(encoding="utf-8"))
    extra = sorted(p for p in folder.rglob("*.md") if p != folder / PRIMARY)
    files = [f"--- File: {p.relative_to(folder).as_posix()} ---\n{p.read_text(encoding='utf-8').strip()}" for p in extra]
    return meta, "\n\n".join(part for part in [body, *files] if part)


def read_skill(user: str, ref: str) -> dict:
    root, sid = _root(user, ref)
    try:
        meta, body = _read(root, sid)
    except OSError:
        raise ValueError(f"skill {ref!r} not found")
    if not body:
        raise ValueError(f"skill {ref!r} is empty")
    return {"id": ref, "name": meta.get("name") or sid, "body": body}


def skill_context(skill: dict) -> str:
    return f'[Skill "{skill["name"]}": follow this playbook for the request above]\n{skill["body"]}\n[End of skill]'
