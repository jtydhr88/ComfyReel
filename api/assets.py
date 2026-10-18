from pathlib import Path

from aiohttp import web

from ._common import routes

ASSETS = Path(__file__).parent.parent / "assets"
SCENE3D = (ASSETS / "scene3d").resolve()
FONTS = (ASSETS / "fonts").resolve()
SCENE3D_TYPES = {".glb": "model/gltf-binary", ".json": "application/json"}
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
