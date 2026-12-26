import asyncio
import hashlib
import os
import re
import uuid

import av
from aiohttp import web
from PIL import Image, ImageOps

from ..alpha_video import decoded, on_grey, picture
from ._common import app_path, routes
from .bot_media import VIDEO_EXT, video_frame, view_path

SIZES = (256, 512, 1024)
SKIP_FACTOR = 1.25
QUALITY = 85
# where a video's still is looked for, as shares of its length: a third in first, the start last
STILL_AT = (1 / 3, 1 / 2, 2 / 3, 1 / 6, 5 / 6, 0.0)
DARK = 18
PLAIN_SHARE = 0.9
PLAIN_DISTANCE = 30
SCAN_FRAMES = 96
SVG_HEAD = 16384
SVG_TAG = re.compile(r"<svg\b[^>]*>", re.IGNORECASE)
SVG_BOX = re.compile(r'\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)')


def _size(max_edge: int) -> int:
    return next((s for s in SIZES if max_edge <= s), SIZES[-1])


def plainness(im: Image.Image) -> float:
    """How little a picture shows: 1 for near-black, else the share of pixels close to its median colour."""
    raw = on_grey(im).convert("RGB").resize((48, 48)).tobytes()
    pixels = [raw[i : i + 3] for i in range(0, len(raw), 3)]
    if sum(sum(p) for p in pixels) / (3 * len(pixels)) < DARK:
        return 1.0
    median = [sorted(p[c] for p in pixels)[len(pixels) // 2] for c in range(3)]
    close = sum(1 for p in pixels if sum(abs(p[c] - median[c]) for c in range(3)) < PLAIN_DISTANCE)
    return close / len(pixels)


def _frame_at(container, stream, seconds: float) -> Image.Image | None:
    """The first frame at or after `seconds`: a seek lands on the key frame before it, decoding goes on from there."""
    container.seek(int(seconds / stream.time_base), stream=stream)
    last = None
    for frame in decoded(container, stream):
        last = frame
        if frame.time is None or frame.time >= seconds - 1e-3:
            break
    return picture(last) if last is not None else None


def video_still(path: str, at: float = 0) -> Image.Image:
    """The frame a video node shows: from about a third in, or the first one there that is neither near-black nor near-uniform."""
    with av.open(path) as container:
        stream = container.streams.video[0]
        length = float(stream.duration * stream.time_base) if stream.duration and stream.time_base else (container.duration or 0) / av.time_base
        if at > 0 and stream.time_base:
            im = _frame_at(container, stream, min(at, max(0.0, length - 1 / float(stream.average_rate or 30))) if length else at)
            if im is not None:
                return im
        best: tuple[float, Image.Image] | None = None
        if length > 0 and stream.time_base:
            for share in STILL_AT:
                im = _frame_at(container, stream, share * length)
                if im is None:
                    continue
                score = plainness(im)
                if score < PLAIN_SHARE:
                    return im
                if best is None or score < best[0]:
                    best = (score, im)
        else:
            for i, frame in enumerate(decoded(container, stream)):
                im = picture(frame)
                score = plainness(im)
                if score < PLAIN_SHARE:
                    return im
                if best is None or score < best[0]:
                    best = (score, im)
                if i >= SCAN_FRAMES:
                    break
        if best is None:
            raise ValueError("video has no frames")
        return best[1]


def thumb_for(url: str, max_edge: int, at: float = 0) -> str:
    src = view_path(url)
    if src.lower().endswith(".svg"):
        return src
    size = _size(max_edge)
    video = src.lower().endswith(VIDEO_EXT)
    st = os.stat(src)
    key = hashlib.sha1(f"{src}|{st.st_size}|{st.st_mtime_ns}|{size}|alpha|{at if video else 0}".encode()).hexdigest()
    dest = app_path("thumbs", f"{key}.webp")
    if os.path.isfile(dest):
        return dest
    with (video_still(src, at) if video else Image.open(src)) as im:
        if not video and not getattr(im, "is_animated", False) and max(im.size) <= size * SKIP_FACTOR:
            return src
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGBA" if "A" in im.getbands() or "transparency" in im.info else "RGB")
        im.thumbnail((size, size), Image.LANCZOS)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        tmp = f"{dest}.{uuid.uuid4().hex[:8]}.tmp"
        im.save(tmp, format="WEBP", quality=QUALITY)
    os.replace(tmp, dest)
    return dest


def svg_size(path: str) -> tuple[int, int]:
    with open(path, encoding="utf-8", errors="replace") as f:
        tag = SVG_TAG.search(f.read(SVG_HEAD))
    if not tag:
        raise ValueError("not an SVG")
    width, height = (re.search(rf'\s{k}="\s*([\d.]+)(?:px)?\s*"', tag[0]) for k in ("width", "height"))
    if width and height:
        return round(float(width[1])), round(float(height[1]))
    box = SVG_BOX.search(tag[0])
    if not box:
        raise ValueError("SVG has no size")
    return round(float(box[1])), round(float(box[2]))


def size_of(url: str) -> tuple[int, int]:
    src = view_path(url)
    if src.lower().endswith(".svg"):
        return svg_size(src)
    with (video_frame(src) if src.lower().endswith(VIDEO_EXT) else Image.open(src)) as im:
        w, h = im.size
        return (h, w) if im.getexif().get(0x0112, 1) in (5, 6, 7, 8) else (w, h)


@routes.get("/comfyreel/thumb/size")
async def thumb_size(request: web.Request) -> web.Response:
    try:
        w, h = await asyncio.get_running_loop().run_in_executor(None, size_of, request.query.get("url", ""))
    except (ValueError, OSError):
        raise web.HTTPNotFound()
    return web.json_response({"width": w, "height": h})


@routes.get("/comfyreel/thumb")
async def thumb(request: web.Request) -> web.StreamResponse:
    url = request.query.get("url", "")
    max_edge = int(request.query.get("max", "256")) if request.query.get("max", "256").isdigit() else 256
    try:
        at = float(request.query.get("t") or 0)
        path = await asyncio.get_running_loop().run_in_executor(None, thumb_for, url, max_edge, at)
    except (ValueError, OSError):
        raise web.HTTPNotFound()
    headers = {"Cache-Control": "no-cache"}
    if path.endswith(".webp"):
        headers["Content-Type"] = "image/webp"
    elif path.lower().endswith(".svg"):
        headers.update({"Content-Type": "image/svg+xml", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
                        "X-Content-Type-Options": "nosniff"})
    return web.FileResponse(path, headers=headers)
