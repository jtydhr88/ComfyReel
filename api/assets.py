import json
import shutil
from pathlib import Path

import folder_paths
from aiohttp import web

from ._common import routes

ASSETS = Path(__file__).parent.parent / "assets"
SCENE3D = (ASSETS / "scene3d").resolve()
FONTS = (ASSETS / "fonts").resolve()
SCENE3D_TYPES = {".glb": "model/gltf-binary", ".json": "application/json"}
CHARACTERS = (ASSETS / "characters").resolve()
VOICES = (ASSETS / "voices").resolve()
VOICE_TYPES = {".mp3": "audio/mpeg"}
STAGED = "comfyreel/builtin"
FONT_TYPES = {".ttf": "font/ttf", ".otf": "font/otf", ".woff2": "font/woff2", ".json": "application/json"}


def asset(root: Path, types: dict[str, str], name: str) -> web.StreamResponse:
    path = (root / name).resolve()
    if not path.is_relative_to(root) or path.suffix not in types or not path.is_file():
        raise web.HTTPNotFound()
    return web.FileResponse(path, headers={"Content-Type": types[path.suffix], "Cache-Control": "max-age=86400"})


@routes.get("/comfyreel/scene3d/{path:.+}")
async def scene3d_file(request: web.Request) -> web.StreamResponse:
    return asset(SCENE3D, SCENE3D_TYPES, request.match_info["path"])


@routes.get("/comfyreel/fonts/{path:.+}")
async def font_file(request: web.Request) -> web.StreamResponse:
    return asset(FONTS, FONT_TYPES, request.match_info["path"])


@routes.get("/comfyreel/builtin-voices/{path:.+}")
async def voice_file(request: web.Request) -> web.StreamResponse:
    return asset(VOICES, VOICE_TYPES, request.match_info["path"])


def _stage(source: Path, name: str) -> dict:
    """Copy a bundled file into the input folder, so workflows can load it like an upload."""
    target = Path(folder_paths.get_input_directory()) / STAGED / name
    if not target.is_file() or target.stat().st_size != source.stat().st_size:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    return {"filename": name, "subfolder": STAGED, "type": "input"}


def _manifest(root: Path) -> list:
    path = root / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else []


@routes.get("/comfyreel/builtin-voices")
async def builtin_voices(_request: web.Request) -> web.Response:
    rows = _manifest(VOICES)
    for row in rows:
        row["ref"] = _stage(VOICES / "designed" / row["file"], f"voice-{row['file']}")
    return web.json_response({"voices": rows})


@routes.get("/comfyreel/builtin-characters")
async def builtin_characters(_request: web.Request) -> web.Response:
    rows = _manifest(CHARACTERS)
    for row in rows:
        row["refs"] = {kind: _stage(CHARACTERS / row["id"] / file, f"character-{row['id']}-{file}") for kind, file in row["files"].items()}
    return web.json_response({"characters": rows})
