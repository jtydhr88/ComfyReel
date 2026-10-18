import os

import folder_paths
from aiohttp import web

from ._common import error, request_user, routes
from .settings import bot_disabled, bot_enabled

FILE_MAX = 1_000_000
LIST_MAX = 500


def root(user: str, project: str) -> str:
    if not project or project.strip(".") == "" or any(c in project for c in "/\\:"):
        raise ValueError(f"bad project {project!r}")
    return os.path.join(folder_paths.get_public_user_directory(user), "comfyreel", "workspace", project)


def resolve(user: str, project: str, path: str) -> str:
    path = str(path or "").strip()
    if not path or os.path.isabs(path) or os.path.splitdrive(path)[0] or path.startswith(("/", "\\")):
        raise ValueError(f"{path!r} is not a relative workspace path")
    base = os.path.realpath(root(user, project))
    target = os.path.realpath(os.path.join(base, path))
    if os.path.commonpath([base, target]) != base or target == base:
        raise ValueError(f"{path!r} is outside the workspace")
    return target


def list_files(user: str, project: str) -> list[dict]:
    base = os.path.realpath(root(user, project))
    files = []
    for folder, _, names in os.walk(base):
        for name in sorted(names):
            full = os.path.join(folder, name)
            files.append({"path": os.path.relpath(full, base).replace("\\", "/"), "size": os.path.getsize(full)})
            if len(files) >= LIST_MAX:
                return files
    return files


def read_file(user: str, project: str, path: str) -> str:
    target = resolve(user, project, path)
    if not os.path.isfile(target):
        raise ValueError(f"no workspace file {path!r}; call list_files")
    if os.path.getsize(target) > FILE_MAX:
        raise ValueError(f"{path!r} is larger than {FILE_MAX} bytes")
    with open(target, encoding="utf-8") as f:
        try:
            return f.read()
        except UnicodeDecodeError:
            raise ValueError(f"{path!r} is not a UTF-8 text file") from None


def write_file(user: str, project: str, path: str, text: str, append: bool = False) -> int:
    target = resolve(user, project, path)
    if len(text.encode("utf-8")) > FILE_MAX:
        raise ValueError(f"text is larger than {FILE_MAX} bytes")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "a" if append else "w", encoding="utf-8", newline="") as f:
        f.write(text)
    return os.path.getsize(target)


@routes.get("/comfyreel/bot/workspace")
async def workspace_get(request: web.Request) -> web.Response:
    if not bot_enabled():
        return bot_disabled()
    user = request_user(request)
    project = request.query.get("project", "")
    path = request.query.get("path", "")
    try:
        if not path:
            return web.json_response({"files": list_files(user, project)})
        return web.json_response({"path": path, "text": read_file(user, project, path)})
    except ValueError as e:
        return error(str(e), 404)
