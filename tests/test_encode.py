from __future__ import annotations

import io

import av
import pytest
from aiohttp import web

from ComfyReel.api import encode


def jpeg(width: int, height: int, value: int) -> bytes:
    out = io.BytesIO()
    with av.open(out, "w", format="mjpeg") as container:
        stream = container.add_stream("mjpeg", rate=1)
        stream.width, stream.height, stream.pix_fmt = width, height, "yuvj420p"
        frame = av.VideoFrame(width, height, "rgb24")
        frame.planes[0].update(bytes([value]) * (frame.planes[0].line_size * height))
        for packet in stream.encode(frame.reformat(format="yuvj420p")):
            container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)
    return out.getvalue()


def test_frames_come_out_as_one_h264_high_video_tagged_bt709():
    encoding = encode.Encoding(64, 48, 30, 400_000)
    for value in (0, 128, 255):
        encoding.add(jpeg(64, 48, value))
    with av.open(io.BytesIO(encoding.finish())) as container:
        stream = container.streams.video[0]
        context = stream.codec_context
        frames = [f.to_ndarray(format="gray").mean() for f in container.decode(stream)]
        assert (context.name, context.profile, context.width, context.height) == ("h264", "High", 64, 48)
        assert (context.colorspace, context.color_primaries, context.color_trc) == (1, 1, 13)
        assert float(stream.average_rate) == 30
    assert len(frames) == 3 and frames[0] < 40 < frames[1] < 200 < frames[2]


def test_each_frame_lasts_one_tick_of_the_frame_rate():
    encoding = encode.Encoding(64, 48, 30, 400_000)
    for i in range(60):
        encoding.add(jpeg(64, 48, i * 4))
    with av.open(io.BytesIO(encoding.finish())) as container:
        stream = container.streams.video[0]
        assert (stream.frames, float(stream.average_rate), round(container.duration / av.time_base, 3)) == (60, 30, 2)


def test_a_frame_scales_to_the_video_size():
    encoding = encode.Encoding(64, 48, 30, 400_000)
    encoding.add(jpeg(32, 24, 200))
    with av.open(io.BytesIO(encoding.finish())) as container:
        frame = next(container.decode(video=0))
    assert (frame.width, frame.height) == (64, 48)


def test_sizes_must_be_whole_numbers_in_range():
    assert encode.whole({"fps": 30}, "fps", 240) == 30
    for bad in ({}, {"fps": 0}, {"fps": 241}, {"fps": 29.97}, {"fps": True}, {"fps": "30"}):
        with pytest.raises(web.HTTPBadRequest):
            encode.whole(bad, "fps", 240)
