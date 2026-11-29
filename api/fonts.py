"""Bundled open-licence fonts: downloaded into assets/fonts the first time the font list is asked for."""

import asyncio
import io
import json
import logging
import os
import uuid
import zipfile
from pathlib import Path

import aiohttp
from aiohttp import web
from yarl import URL

from ._common import routes
from .assets import asset

ASSETS = Path(__file__).parent.parent / "assets"
CATALOG = ASSETS / "fonts.json"
FONTS = (ASSETS / "fonts").resolve()
FONT_TYPES = {".ttf": "font/ttf", ".otf": "font/otf", ".woff2": "font/woff2", ".json": "application/json"}
PARALLEL = 4
TIMEOUT = aiohttp.ClientTimeout(total=None, sock_connect=20, sock_read=60)
ROW_KEYS = ("family", "zh", "file", "weight", "license")

log = logging.getLogger("comfyreel.fonts")


class Downloads:
    def __init__(self) -> None:
        self.task: asyncio.Task | None = None
        self.error: str | None = None


DOWNLOADS = Downloads()


def catalog() -> list[dict]:
    return json.loads(CATALOG.read_text(encoding="utf-8"))


def license_path(font: dict) -> Path:
    return FONTS / "licenses" / f"{Path(font['file']).stem}.txt"


def ready(font: dict) -> bool:
    """The licence is written before the font, so a font file on disk means both are there."""
    return (FONTS / font["file"]).is_file()


def row(font: dict) -> dict:
    return {k: font[k] for k in ROW_KEYS if k in font}


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def unzip(data: bytes, entry: str) -> bytes:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            if name == entry or name.endswith(f"/{entry}"):
                return z.read(name)
    raise ValueError(f"{entry} not found in zip")


async def fetch(session: aiohttp.ClientSession, url: str) -> bytes:
    async with session.get(URL(url, encoded=True)) as res:
        res.raise_for_status()
        return await res.read()


async def download_font(session: aiohttp.ClientSession, font: dict) -> None:
    await asyncio.to_thread(write_atomic, license_path(font), await fetch(session, font["license_url"]))
    data = await fetch(session, font["url"])
    if font.get("zip_entry"):
        data = await asyncio.to_thread(unzip, data, font["zip_entry"])
    await asyncio.to_thread(write_atomic, FONTS / font["file"], data)


async def download_missing() -> None:
    fonts = catalog()
    gate = asyncio.Semaphore(PARALLEL)
    errors: list[str] = []

    async def one(session: aiohttp.ClientSession, font: dict) -> None:
        async with gate:
            try:
                await download_font(session, font)
            except Exception as e:
                log.warning("font %s: %s", font["family"], e)
                errors.append(f"{font['family']}: {e}")

    try:
        async with aiohttp.ClientSession(timeout=TIMEOUT, trust_env=True) as session:
            await asyncio.gather(*(one(session, f) for f in fonts if not ready(f)))
        await asyncio.to_thread(write_atomic, FONTS / "manifest.json", json.dumps([row(f) for f in fonts if ready(f)], ensure_ascii=False, indent=2).encode())
    except Exception as e:
        errors.append(str(e))
    DOWNLOADS.error = errors[0] if errors else None


def start(retry: bool = False) -> None:
    """Start one background download of the missing fonts; a running one, or a failed one without retry, is left alone."""
    if (DOWNLOADS.task and not DOWNLOADS.task.done()) or (DOWNLOADS.error and not retry):
        return
    DOWNLOADS.error = None
    DOWNLOADS.task = asyncio.get_running_loop().create_task(download_missing())


def library() -> dict:
    fonts = catalog()
    rows = [row(f) for f in fonts if ready(f)]
    if len(rows) < len(fonts):
        start()
    downloading = bool(DOWNLOADS.task and not DOWNLOADS.task.done())
    return {"fonts": rows, "ready": len(rows), "total": len(fonts), "downloading": downloading, "error": DOWNLOADS.error}


@routes.get("/comfyreel/font-library")
async def font_library(_request: web.Request) -> web.Response:
    return web.json_response(library())


@routes.post("/comfyreel/font-library/download")
async def font_library_download(_request: web.Request) -> web.Response:
    start(retry=True)
    return web.json_response(library())


@routes.get("/comfyreel/fonts/{path:.+}")
async def font_file(request: web.Request) -> web.StreamResponse:
    return asset(FONTS, FONT_TYPES, request.match_info["path"])
