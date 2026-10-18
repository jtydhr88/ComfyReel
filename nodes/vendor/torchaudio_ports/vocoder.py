import math

import torch

NFFT = 2048
HOP = NFFT // 4


def phase_vocoder(spec, rate):
    if rate == 1.0:
        return spec
    steps = torch.arange(0, spec.shape[-1], rate, device=spec.device, dtype=spec.real.dtype)
    alphas = steps % 1.0
    advance = torch.linspace(0, math.pi * HOP, spec.shape[-2], device=spec.device, dtype=spec.real.dtype)[:, None]
    phase_0 = spec[..., :1].angle()
    spec = torch.nn.functional.pad(spec, [0, 2])
    spec_0 = spec.index_select(-1, steps.long())
    spec_1 = spec.index_select(-1, (steps + 1).long())
    phase = spec_1.angle() - spec_0.angle() - advance
    phase = phase - 2 * math.pi * torch.round(phase / (2 * math.pi)) + advance
    phase = torch.cumsum(torch.cat([phase_0, phase[..., :-1]], dim=-1), -1)
    return torch.polar(alphas * spec_1.abs() + (1 - alphas) * spec_0.abs(), phase)


def stretch(wave, rate):
    window = torch.hann_window(NFFT, device=wave.device, dtype=wave.dtype)
    spec = phase_vocoder(torch.stft(wave.reshape(-1, wave.shape[-1]), NFFT, HOP, window=window, return_complex=True), rate)
    return torch.istft(spec, NFFT, HOP, window=window).view(*wave.shape[:-1], -1)
