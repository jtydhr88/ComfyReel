import math

import torch

EPS = 1e-6


def rate_indices(count, fps, rate):
    """The source frames shown at `rate` frames a second: for each output time, the frame on screen then."""
    if count <= 0 or fps <= 0 or rate <= 0:
        return []
    n = max(1, math.ceil(count * rate / fps - EPS))
    return [min(count - 1, math.floor(k * fps / rate + EPS)) for k in range(n)]


class ReelFrameRate:
    """Frames of a clip read at another frame rate: frames are repeated or dropped so the clip keeps its length."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "fps": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 1000.0, "step": 0.01, "tooltip": "Frame rate of the frames given."}),
                "rate": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 1000.0, "step": 0.01, "tooltip": "Frame rate to read them at."}),
            }
        }

    RETURN_TYPES = ("IMAGE", "INT")
    RETURN_NAMES = ("images", "count")
    FUNCTION = "resample"
    CATEGORY = "ComfyReel"

    def resample(self, images, fps, rate):
        if abs(fps - rate) < EPS:
            return (images, images.shape[0])
        index = torch.tensor(rate_indices(images.shape[0], fps, rate), dtype=torch.long)
        out = images.index_select(0, index)
        return (out, out.shape[0])


class ReelReverseFrames:
    """The frames of a batch in reverse order, last frame first."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",)}}

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "reverse"
    CATEGORY = "ComfyReel"

    def reverse(self, images):
        return (images.flip(0),)


NODE_CLASS_MAPPINGS = {"ComfyReelFrameRate": ReelFrameRate, "ComfyReelReverseFrames": ReelReverseFrames}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelFrameRate": "ComfyReel Frame Rate", "ComfyReelReverseFrames": "ComfyReel Reverse Frames"}
