import comfy.model_management as mm
import comfy.utils
import torch


def _on_device(upscale_model):
    """Loads the model where it runs; returns its device and how to put it away again."""
    patcher = getattr(upscale_model, "patcher", None)
    if patcher is not None:
        mm.load_models_gpu([patcher], force_full_load=True)
        return patcher.load_device, lambda: None
    device = mm.get_torch_device()
    upscale_model.to(device)
    return device, upscale_model.cpu


TILE = 512
OVERLAP = 32


class _Tiles:
    """Counts finished tiles for the progress bar; a cancel lands between two tiles."""

    def __init__(self, total):
        self.bar = comfy.utils.ProgressBar(total)

    def update(self, n):
        mm.throw_exception_if_processing_interrupted()
        self.bar.update(n)


class ReelUpscaleFrames:
    """Upscales video frames with a model a few at a time, in tiles like the core upscale node, and scales
    each group to the asked size at once, so only the target-size frames are kept."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "upscale_model": ("UPSCALE_MODEL",),
                "images": ("IMAGE",),
                "width": ("INT", {"default": 1920, "min": 16, "max": 16384, "step": 2}),
                "height": ("INT", {"default": 1080, "min": 16, "max": 16384, "step": 2}),
                "per_batch": ("INT", {"default": 4, "min": 1, "max": 256}),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "upscale"
    CATEGORY = "ComfyReel"

    def upscale(self, upscale_model, images, width, height, per_batch):
        device, put_away = _on_device(upscale_model)
        frames = images[..., :3]
        count = frames.shape[0]
        out = torch.empty((count, height, width, 3), dtype=torch.float32)
        scale = getattr(upscale_model, "scale", 4)
        per_frame = comfy.utils.get_tiled_scale_steps(frames.shape[2], frames.shape[1], tile_x=TILE, tile_y=TILE, overlap=OVERLAP)
        tiles = _Tiles(count * per_frame)
        try:
            for start in range(0, count, per_batch):
                mm.throw_exception_if_processing_interrupted()
                group = frames[start:start + per_batch].movedim(-1, -3).to(device, torch.float32)
                with torch.no_grad():
                    big = comfy.utils.tiled_scale(group, lambda a: upscale_model(a.float()), tile_x=TILE, tile_y=TILE, overlap=OVERLAP,
                                                  upscale_amount=scale, pbar=tiles, output_device=mm.intermediate_device())
                big = big.float().clamp(0, 1)
                small = comfy.utils.common_upscale(big, width, height, "lanczos", "disabled")
                out[start:start + group.shape[0]] = small.movedim(-3, -1).cpu()
                del big, small, group
        finally:
            put_away()
        return (out,)


NODE_CLASS_MAPPINGS = {"ComfyReelUpscaleFrames": ReelUpscaleFrames}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelUpscaleFrames": "ComfyReel Upscale Video Frames"}
