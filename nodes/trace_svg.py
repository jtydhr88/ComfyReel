import re
from io import BytesIO

import torch
import torch.nn.functional as F

try:
    import vtracer
except ImportError:
    vtracer = None

from comfy_api.latest._util.image_types import SVG

SIZE = re.compile(r'(<svg\b[^>]*?)width="([\d.]+)" height="([\d.]+)"')


class ReelTraceSVG:
    """Traces the color areas of a picture into SVG paths with VTracer; masked areas stay transparent."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {"images": ("IMAGE",)},
            "optional": {"mask": ("MASK", {"tooltip": "Transparent areas of the picture, e.g. the MASK output of Load Image."})},
        }

    RETURN_TYPES = ("SVG",)
    FUNCTION = "trace"
    CATEGORY = "ComfyReel"

    def trace(self, images, mask=None):
        height, width = images.shape[1:3]
        alpha = images[..., 3:] if images.shape[-1] == 4 else torch.ones_like(images[..., :1])
        if mask is not None:
            alpha = 1 - F.interpolate(mask.reshape(-1, 1, mask.shape[-2], mask.shape[-1]), size=(height, width), mode="bilinear").movedim(1, -1).to(images).expand(images.shape[0], -1, -1, -1)
        pixels = (torch.cat([images[..., :3], alpha], dim=-1) * 255).clamp(0, 255).byte().cpu().numpy()
        svgs = [SIZE.sub(r'\1viewBox="0 0 \2 \3" width="\2" height="\3"', vtracer.convert_pixels(frame.tobytes(), width, height), count=1) for frame in pixels]
        return (SVG([BytesIO(svg.encode("utf-8")) for svg in svgs]),)


NODE_CLASS_MAPPINGS = {"ComfyReelTraceSVG": ReelTraceSVG} if vtracer else {}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelTraceSVG": "ComfyReel Trace SVG"} if vtracer else {}
