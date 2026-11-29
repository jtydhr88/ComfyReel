import comfy.model_management
import comfy.utils
import pytest
import torch
import torch.nn.functional as F

from ComfyReel.nodes.upscale_frames import ReelUpscaleFrames


class FourTimes:
    """Stands in for an upscale model: repeats every pixel 4x4 and counts the frames it is given per call."""

    def __init__(self):
        self.calls = []

    def to(self, *_a, **_k):
        return self

    def cpu(self):
        return self

    def __call__(self, x):
        self.calls.append(x.shape[0])
        return x.repeat_interleave(4, dim=2).repeat_interleave(4, dim=3)


@pytest.fixture
def comfy_parts(monkeypatch):
    monkeypatch.setattr(comfy.model_management, "get_torch_device", lambda: torch.device("cpu"), raising=False)
    def tiled(samples, function, pbar=None, **_k):
        out = torch.cat([function(samples[b:b + 1]) for b in range(samples.shape[0])])
        pbar.update(samples.shape[0])
        return out

    monkeypatch.setattr(comfy.model_management, "intermediate_device", lambda: torch.device("cpu"), raising=False)
    monkeypatch.setattr(comfy.utils, "get_tiled_scale_steps", lambda *_a, **_k: 1, raising=False)
    monkeypatch.setattr(comfy.utils, "tiled_scale", tiled, raising=False)
    monkeypatch.setattr(comfy.utils, "common_upscale", lambda s, w, h, _m, _c: F.interpolate(s, size=(h, w), mode="area"), raising=False)
    return monkeypatch


def test_upscales_a_few_frames_at_a_time_straight_to_the_asked_size(comfy_parts):
    model = FourTimes()
    frames = torch.rand(10, 8, 12, 3)
    (out,) = ReelUpscaleFrames().upscale(model, frames, width=24, height=16, per_batch=4)
    assert model.calls == [1] * 10
    assert out.shape == (10, 16, 24, 3)
    assert torch.allclose(out[:, ::2, ::2], frames, atol=1e-6)


def test_a_cancel_lands_before_the_next_group(comfy_parts):
    model = FourTimes()
    checks = []

    def interrupted():
        checks.append(1)
        if len(checks) > 1:
            raise RuntimeError("interrupted")

    comfy_parts.setattr(comfy.model_management, "throw_exception_if_processing_interrupted", interrupted)
    with pytest.raises(RuntimeError, match="interrupted"):
        ReelUpscaleFrames().upscale(model, torch.rand(12, 4, 4, 3), width=8, height=8, per_batch=4)
    assert model.calls == [1] * 4
