import json
import os
from fractions import Fraction

import av
import numpy as np
import torch
import torch.nn.functional as F

import comfy.model_management
import comfy.utils
import folder_paths

from .timeline import media_path

THREADS = 4
THRESHOLD = 20.0


def _gauss(x: torch.Tensor, sigma: float) -> torch.Tensor:
    radius = max(1, int(round(sigma * 3)))
    k = torch.exp(-((torch.arange(-radius, radius + 1, dtype=torch.float32) / sigma) ** 2) / 2)
    k = k / k.sum()
    x = F.pad(x, (radius, radius, 0, 0), mode="replicate")
    x = F.conv2d(x, k.view(1, 1, 1, -1))
    x = F.pad(x, (0, 0, radius, radius), mode="replicate")
    return F.conv2d(x, k.view(1, 1, -1, 1))


def _wide_blur(x: torch.Tensor, sigma: float) -> torch.Tensor:
    h, w = x.shape[-2:]
    small = F.avg_pool2d(x, 4, ceil_mode=True)
    return F.interpolate(_gauss(small, max(1.0, sigma / 4)), size=(h, w), mode="bilinear", align_corners=False)


def _gray(rgb: torch.Tensor) -> torch.Tensor:
    return (rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114)[None, None]


def box_mask(boxes: list, width: int, height: int) -> torch.Tensor:
    m = torch.zeros((1, 1, height, width))
    for x, y, w, h in boxes:
        x0, y0 = max(0, round(x * width)), max(0, round(y * height))
        x1, y1 = min(width, round((x + w) * width)), min(height, round((y + h) * height))
        m[..., y0:y1, x0:x1] = 1
    return _gauss(m, 2)


def subtitle_mask(src: torch.Tensor, gen: torch.Tensor, mode: str, boxes_m: torch.Tensor | None) -> torch.Tensor:
    h, w = src.shape[:2]
    text = boxes_m is not None or mode == "Text"
    top = 0 if text else int(round(h * 0.6 / 2) * 2)
    d = _gray(src[top:]) - _gray(gen[top:])
    local = d - _wide_blur(d, w / 80)
    e = local.abs() if text else local.clamp(min=0)
    e = (_gauss(e, 1.5) > THRESHOLD).float()
    grow = max(4, round(w / 160))
    e = F.max_pool2d(e, 2 * grow + 1, stride=1, padding=grow)
    e = _gauss(e, 3)
    m = torch.zeros((1, 1, h, w))
    m[..., top:, :] = e
    if boxes_m is not None:
        m = m * boxes_m
    return m[0, 0, :, :, None].clamp(0, 1)


def _frames(path: str, width: int, height: int):
    with av.open(path) as container:
        stream = container.streams.video[0]
        stream.thread_type = "AUTO"
        for frame in container.decode(stream):
            if frame.width != width or frame.height != height:
                frame = frame.reformat(width=width, height=height, interpolation="LANCZOS")
            yield frame.to_ndarray(format="rgb24")


def _copy_audio(src: str, out: av.container.OutputContainer):
    container = av.open(src)
    if not container.streams.audio:
        container.close()
        return None
    stream = container.streams.audio[0]
    try:
        target = out.add_stream_from_template(stream)
        return container, stream, target, False
    except (ValueError, av.FFmpegError):
        target = out.add_stream("aac", rate=stream.rate or 48000, layout="stereo")
        return container, stream, target, True


def merge(spec: dict, path: str, resolve=media_path) -> int:
    source = resolve(spec["source"])
    chunks = [(resolve(c["file"]), int(c["frames"])) for c in spec["chunks"]]
    mode = spec.get("mode", "Subtitle")
    with av.open(source) as probe:
        vs = probe.streams.video[0]
        width, height = vs.codec_context.width, vs.codec_context.height
        rate = Fraction(vs.average_rate or vs.guessed_rate or 24).limit_denominator(1001)
    total = sum(n for _, n in chunks)
    boxes = spec.get("boxes") or []
    boxes_m = box_mask(boxes, width, height) if boxes else None
    threads = torch.get_num_threads()
    torch.set_num_threads(THREADS)
    bar = comfy.utils.ProgressBar(total)
    written = 0
    try:
        with av.open(path, "w") as out:
            video = out.add_stream("h264", rate=rate)
            video.width, video.height, video.pix_fmt = width - width % 2, height - height % 2, "yuv420p"
            video.options = {"crf": "14", "preset": "medium", "threads": str(THREADS)}
            audio = _copy_audio(source, out)
            src_frames = _frames(source, width, height)
            for file, count in chunks:
                gen_frames = _frames(file, width, height)
                for _ in range(count):
                    comfy.model_management.throw_exception_if_processing_interrupted()
                    s = next(src_frames, None)
                    if s is None:
                        break
                    g = next(gen_frames, None)
                    if g is None:
                        rgb = s
                    else:
                        st, gt = torch.from_numpy(s).float(), torch.from_numpy(g).float()
                        m = subtitle_mask(st, gt, mode, boxes_m)
                        rgb = (st * (1 - m) + gt * m).round().clamp(0, 255).byte().numpy()
                    frame = av.VideoFrame.from_ndarray(np.ascontiguousarray(rgb[: video.height, : video.width]), format="rgb24")
                    out.mux(video.encode(frame))
                    written += 1
                    bar.update(1)
                gen_frames.close()
            for s in src_frames:
                out.mux(video.encode(av.VideoFrame.from_ndarray(np.ascontiguousarray(s[: video.height, : video.width]), format="rgb24")))
                written += 1
            out.mux(video.encode(None))
            if audio is not None:
                container, stream, target, encode = audio
                with container:
                    if encode:
                        for frame in container.decode(stream):
                            frame.pts = None
                            out.mux(target.encode(frame))
                        out.mux(target.encode(None))
                    else:
                        for packet in container.demux(stream):
                            if packet.dts is None:
                                continue
                            packet.stream = target
                            out.mux(packet)
    finally:
        torch.set_num_threads(threads)
    return written


class SubtitleMerge:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"spec": ("STRING", {"multiline": True}), "filename_prefix": ("STRING", {"default": "comfyreel/nosub"})}}

    RETURN_TYPES = ()
    OUTPUT_NODE = True
    FUNCTION = "merge"
    CATEGORY = "ComfyReel"

    def merge(self, spec: str, filename_prefix: str):
        folder, name, counter, subfolder, _ = folder_paths.get_save_image_path(filename_prefix, folder_paths.get_output_directory())
        file = f"{name}_{counter:05}_.mp4"
        merge(json.loads(spec), os.path.join(folder, file))
        return {"ui": {"images": [{"filename": file, "subfolder": subfolder, "type": "output"}], "animated": (True,)}}


NODE_CLASS_MAPPINGS = {"ComfyReelSubtitleMerge": SubtitleMerge}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelSubtitleMerge": "ComfyReel Subtitle Merge"}
