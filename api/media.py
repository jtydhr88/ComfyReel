import asyncio
from fractions import Fraction

import av
from aiohttp import web

from ._common import bad_request, routes
from .bot_media import MEDIA_ERRORS, view_path


def media_info(path: str) -> dict:
    with av.open(path) as container:
        audio = len(container.streams.audio) > 0
        if not container.streams.video:
            duration = float(container.duration or 0) / av.time_base
            return {"width": 0, "height": 0, "fps": [0, 1], "frames": 0, "duration": duration, "audio": audio}
        stream = container.streams.video[0]
        rate = Fraction(stream.average_rate or stream.guessed_rate or 24).limit_denominator(1001)
        frames = sum(1 for packet in container.demux(stream) if packet.size)
        return {
            "width": stream.codec_context.width,
            "height": stream.codec_context.height,
            "fps": [rate.numerator, rate.denominator],
            "frames": frames,
            "duration": frames / float(rate),
            "audio": audio,
        }


@routes.get("/comfyreel/media-info")
async def get_media_info(request: web.Request) -> web.Response:
    url = request.query.get("url", "")
    try:
        return web.json_response(await asyncio.to_thread(media_info, view_path(url)))
    except MEDIA_ERRORS as e:
        raise bad_request(str(e))
