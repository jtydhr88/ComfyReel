import math

import torch

from ComfyReel.nodes.loudness import ReelLoudness, level_db


def tone(amplitude: float, seconds: float = 2.0, rate: int = 44100) -> torch.Tensor:
    t = torch.arange(int(seconds * rate)) / rate
    return (amplitude * torch.sin(2 * math.pi * 440 * t)).reshape(1, 1, -1).repeat(1, 2, 1)


def test_a_quiet_sound_is_brought_to_the_target():
    quiet = {"waveform": tone(0.02), "sample_rate": 44100}
    (out,) = ReelLoudness().normalize(quiet, target_db=-20.0, peak_db=-1.0)
    assert abs(level_db(out["waveform"], 44100) + 20.0) < 0.2


def test_peaks_stay_under_the_ceiling_and_silence_is_left_alone():
    spiky = tone(0.001)
    spiky[..., 1000] = 0.5
    (out,) = ReelLoudness().normalize({"waveform": spiky, "sample_rate": 44100}, target_db=-10.0, peak_db=-1.0)
    assert float(out["waveform"].abs().max()) <= 10 ** (-1 / 20) + 1e-6
    silent = {"waveform": torch.zeros(1, 2, 44100), "sample_rate": 44100}
    assert ReelLoudness().normalize(silent, -20.0, -1.0)[0] is silent


def test_silent_gaps_do_not_count_towards_the_level():
    gapped = torch.cat([tone(0.1, 1.2), torch.zeros(1, 2, 44100 * 3)], dim=-1)
    assert abs(level_db(gapped, 44100) - level_db(tone(0.1, 1.2), 44100)) < 0.5
