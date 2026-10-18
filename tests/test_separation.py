from __future__ import annotations

import math

import pytest
import torch
from torch import nn

import comfy.ops
from ComfyReel.nodes.vendor.torchaudio_ports import hdemucs, separate, vocoder


@pytest.fixture(autouse=True)
def cast(monkeypatch):
    monkeypatch.setattr(comfy.ops, "cast_to_input", lambda weight, x: weight.to(x), raising=False)


def test_matches_torchaudio_hdemucs():
    models = pytest.importorskip("torchaudio.models")
    torch.manual_seed(0)
    reference = models.hdemucs_high(sources=hdemucs.SOURCES).eval()
    ours = hdemucs.HDemucs(nn).eval()
    ours.load_state_dict(reference.state_dict())
    mix = torch.randn(1, 2, hdemucs.RATE * 3)
    with torch.inference_mode():
        torch.testing.assert_close(ours(mix), reference(mix), atol=1e-4, rtol=1e-4)


@pytest.mark.parametrize("rate", [0.5, 0.8, 1.0, 1.3, 2.0])
def test_matches_torchaudio_phase_vocoder(rate):
    functional = pytest.importorskip("torchaudio.functional")
    spec = torch.randn(2, vocoder.NFFT // 2 + 1, 300, dtype=torch.cfloat)
    advance = torch.linspace(0, math.pi * vocoder.HOP, spec.shape[-2])[..., None]
    torch.testing.assert_close(vocoder.phase_vocoder(spec, rate), functional.phase_vocoder(spec, rate, advance))


def test_stretch_keeps_batch_and_channels():
    wave = torch.randn(2, 2, 44100)
    out = vocoder.stretch(wave, 2.0)
    assert out.shape[:2] == (2, 2)
    assert abs(out.shape[-1] - wave.shape[-1] / 2) < vocoder.NFFT


@pytest.mark.parametrize("seconds", [1, 10, 11, 25.5, 60])
def test_windows_cover_the_clip(seconds):
    length = int(seconds * hdemucs.RATE)
    plan = separate.windows(length)
    assert plan[0][:3] == (0, separate.CHUNK, 0)
    assert all(start < next_start < end for (start, end, *_), (next_start, *_) in zip(plan, plan[1:]))
    assert plan[-1][1] >= length - separate.OVERLAP
