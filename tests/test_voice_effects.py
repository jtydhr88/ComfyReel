from __future__ import annotations

import numpy as np
import pytest
import torch

from ComfyReel.nodes.voice_effects import EFFECTS, ReelVoiceEffect

RATE = 24000


def voice(seconds=2.0, channels=1):
    t = torch.arange(int(seconds * RATE)) / RATE
    tone = sum(torch.sin(2 * torch.pi * 180 * k * t) / k for k in range(1, 60)) * 0.15
    return {"waveform": tone.expand(1, channels, -1).clone(), "sample_rate": RATE}


def band(wave, lo, hi):
    spec = np.abs(np.fft.rfft(wave.numpy())) ** 2
    freqs = np.fft.rfftfreq(len(wave), 1 / RATE)
    return spec[(freqs >= lo) & (freqs < hi)].sum() / spec.sum()


def apply(audio, pitch=0, intensity=0, timbre=0, effect="none"):
    return ReelVoiceEffect().apply(audio, pitch, intensity, timbre, effect)[0]


def test_neutral_settings_return_the_input():
    audio = voice()
    assert apply(audio) is audio


@pytest.mark.parametrize("effect", [e for e in EFFECTS if e != "none"])
def test_every_effect_changes_the_sound(effect):
    audio = voice(channels=2)
    out = apply(audio, effect=effect)
    w = out["waveform"]
    assert out["sample_rate"] == RATE
    assert w.shape[:2] == (1, 2) and w.shape[2] >= audio["waveform"].shape[2] - RATE // 10
    assert torch.isfinite(w).all() and w.abs().max() <= 1
    size = audio["waveform"].shape[2]
    assert (w[..., :size] - audio["waveform"][..., : w.shape[2]]).abs().mean() > 0.01


def test_echoes_keep_a_tail():
    audio = voice(1.0)
    out = apply(audio, effect="spacious_echo")["waveform"][0, 0]
    assert out.shape[0] > RATE * 2
    assert out[int(RATE * 1.2):].abs().max() > 0.02


def test_telephone_keeps_only_the_voice_band():
    audio = voice()
    out = apply(audio, effect="lofi_telephone")["waveform"][0, 0]
    assert band(out, 0, 250) < band(audio["waveform"][0, 0], 0, 250) / 3


def test_brighter_and_crisper_move_energy_up():
    audio = voice()
    src = band(audio["waveform"][0, 0], 3000, 12000)
    assert band(apply(audio, pitch=100)["waveform"][0, 0], 3000, 12000) > src
    assert band(apply(audio, pitch=-100)["waveform"][0, 0], 3000, 12000) < src
    assert band(apply(audio, timbre=100)["waveform"][0, 0], 3000, 12000) > src
    assert band(apply(audio, timbre=-100)["waveform"][0, 0], 3000, 12000) < src


def test_pitch_keeps_the_duration():
    audio = voice()
    out = apply(audio, pitch=-100)["waveform"]
    assert abs(out.shape[2] - audio["waveform"].shape[2]) < RATE // 20


def test_soft_is_quieter_than_strong():
    audio = voice()
    strong = apply(audio, intensity=-100)["waveform"].abs().mean()
    soft = apply(audio, intensity=100)["waveform"].abs().mean()
    assert strong > soft
