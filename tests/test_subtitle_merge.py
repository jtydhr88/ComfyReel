from __future__ import annotations

import json

import av
import numpy as np

from ComfyReel.api.media import media_info
from ComfyReel.nodes.subtitle_merge import SubtitleMerge

W, H, FPS = 160, 96, 24


def scene(i: int, subtitle: bool, sign: bool = True) -> np.ndarray:
    x = np.linspace(40, 120, W)[None, :, None] + (i % 10)
    frame = np.broadcast_to(x, (H, W, 3)).astype(np.uint8).copy()
    if sign:
        frame[8:16, 50:110] = 20
    if subtitle:
        frame[78:86, 40:120] = 235
    return frame


def write(path, frames: list[np.ndarray], sound: bool):
    path.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(path), "w") as out:
        video = out.add_stream("h264", rate=FPS)
        video.width, video.height, video.pix_fmt = W, H, "yuv420p"
        video.options = {"crf": "1"}
        audio = out.add_stream("aac", rate=48000, layout="stereo") if sound else None
        for f in frames:
            out.mux(video.encode(av.VideoFrame.from_ndarray(f, format="rgb24")))
        out.mux(video.encode(None))
        if audio:
            n = int(len(frames) / FPS * 48000)
            wave = np.stack([np.sin(np.arange(n) / 20)] * 2).astype(np.float32) * 0.3
            for start in range(0, n, 1024):
                fr = av.AudioFrame.from_ndarray(np.ascontiguousarray(wave[:, start:start + 1024]), format="fltp", layout="stereo")
                fr.sample_rate, fr.pts = 48000, start
                out.mux(audio.encode(fr))
            out.mux(audio.encode(None))


def decode(path) -> list[np.ndarray]:
    with av.open(str(path)) as c:
        return [f.to_ndarray(format="rgb24").astype(np.int16) for f in c.decode(video=0)]


def test_takes_only_the_subtitles_from_the_redrawn_pieces(fresh_user_dir):
    count = 50
    out_dir = fresh_user_dir / "output"
    write(out_dir / "src.mp4", [scene(i, subtitle=True) for i in range(count)], sound=True)
    for k in range(2):
        frames = [scene(k * 25 + i, subtitle=False, sign=False)[::2, ::2] for i in range(25)]
        write(out_dir / f"part{k}.mp4", frames + [frames[-1]] * 8, sound=False)
    spec = {"source": "src.mp4 [output]", "chunks": [{"file": f"part{k}.mp4 [output]", "frames": 25} for k in range(2)], "mode": "Subtitle", "boxes": []}
    ui = SubtitleMerge().merge(json.dumps(spec), "comfyreel/nosub")["ui"]
    result = out_dir / ui["images"][0]["subfolder"] / ui["images"][0]["filename"]
    info = media_info(str(result))
    assert info["frames"] == count and info["fps"] == [24, 1] and info["audio"]
    assert (info["width"], info["height"]) == (W, H)
    src, got = decode(out_dir / "src.mp4"), decode(result)
    for i in (0, 24, 25, 49):
        assert np.abs(got[i][80:84, 60:100] - src[i][80:84, 60:100]).mean() > 60
        assert np.abs(got[i][8:16, 60:100] - src[i][8:16, 60:100]).mean() < 6
        assert np.abs(got[i][30:60] - src[i][30:60]).mean() < 6


def test_boxes_limit_the_change(fresh_user_dir):
    out_dir = fresh_user_dir / "output"
    write(out_dir / "src.mp4", [scene(i, subtitle=True) for i in range(10)], sound=False)
    write(out_dir / "part.mp4", [scene(i, subtitle=False, sign=False) for i in range(17)], sound=False)
    spec = {"source": "src.mp4 [output]", "chunks": [{"file": "part.mp4 [output]", "frames": 10}], "boxes": [[0, 0, 1, 0.25]]}
    ui = SubtitleMerge().merge(json.dumps(spec), "comfyreel/nosub")["ui"]
    result = out_dir / ui["images"][0]["subfolder"] / ui["images"][0]["filename"]
    src, got = decode(out_dir / "src.mp4"), decode(result)
    assert len(got) == 10
    assert np.abs(got[3][9:15, 60:100] - src[3][9:15, 60:100]).mean() > 60
    assert np.abs(got[3][80:84, 60:100] - src[3][80:84, 60:100]).mean() < 6
