import re
from pathlib import Path

from aiohttp import web

from . import skill_store
from ._common import bad_request, json_body, request_user, routes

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


def _builtin(sid: str) -> tuple[dict, str]:
    return parse((BUILTIN_DIR / f"{sid}.md").read_text(encoding="utf-8"))


def _mine(user: str, sid: str) -> tuple[dict, str]:
    skill = skill_store.get_skill(user, sid)
    if skill is None:
        raise OSError(sid)
    files = skill["files"]
    meta, body = parse(files.get(PRIMARY, ""))
    if not skill["folder"]:
        return meta, body
    extra = sorted(p for p in files if p != PRIMARY and p.endswith(".md"))
    blocks = [f"--- File: {p} ---\n{files[p].strip()}" for p in extra]
    return meta, "\n\n".join(part for part in [body, *blocks] if part)


def read_skill(user: str, ref: str) -> dict:
    source, _, sid = ref.partition(":")
    if not _ID.match(sid) or source not in ("builtin", "user"):
        raise ValueError(f"bad skill id {ref!r}")
    try:
        meta, body = _builtin(sid) if source == "builtin" else _mine(user, sid)
    except OSError:
        raise ValueError(f"skill {ref!r} not found")
    if not body:
        raise ValueError(f"skill {ref!r} is empty")
    return {"id": ref, "name": meta.get("name") or sid, "body": body}


def skill_context(skill: dict) -> str:
    return f'[Skill "{skill["name"]}": follow this playbook for the request above]\n{skill["body"]}\n[End of skill]'


def _sid(request: web.Request) -> str:
    sid = request.match_info["sid"]
    if not _ID.match(sid):
        raise bad_request("bad skill id")
    return sid


def _files(body: dict) -> dict[str, str]:
    files = body.get("files")
    ok = isinstance(files, dict) and isinstance(files.get(PRIMARY), str)
    ok = ok and all(isinstance(p, str) and p and not p.startswith("/") and ".." not in p.split("/") and isinstance(t, str) for p, t in files.items())
    if not ok:
        raise bad_request(f"files must map relative paths to text and include {PRIMARY}")
    return files


@routes.get("/comfyreel/skills")
async def list_skills(request: web.Request) -> web.Response:
    return web.json_response({"skills": skill_store.list_skills(request_user(request))})


@routes.put("/comfyreel/skills/{sid}")
async def save_skill(request: web.Request) -> web.Response:
    user = request_user(request)
    sid = _sid(request)
    body = await json_body(request)
    files = _files(body)
    folder = body.get("folder") is True
    if not folder and len(files) > 1:
        raise bad_request("a single-file skill has only " + PRIMARY)
    return web.json_response(skill_store.save_skill(user, sid, folder, files))


@routes.delete("/comfyreel/skills/{sid}")
async def delete_skill(request: web.Request) -> web.Response:
    skill_store.delete_skill(request_user(request), _sid(request))
    return web.json_response({"ok": True})
