import torch

from .hdemucs import RATE, SOURCES

CHUNK = int(RATE * 10.0 * 1.1)
OVERLAP = 0.1 * RATE


def windows(length):
    plan = []
    fade_in, fade_out = 0, int(OVERLAP)
    start, end = 0, CHUNK
    while start < length - OVERLAP:
        plan.append((start, end, fade_in, fade_out))
        if start == 0:
            fade_in = int(OVERLAP)
            start += int(CHUNK - OVERLAP)
        else:
            start += CHUNK
        end += CHUNK
        if end >= length:
            fade_out = 0
    return plan


def fade(chunk, fade_in, fade_out):
    ramp = torch.ones(chunk.shape[-1], device=chunk.device, dtype=chunk.dtype)
    if fade_in:
        ramp[:fade_in] = torch.linspace(0, 1, fade_in, device=chunk.device, dtype=chunk.dtype)
    if fade_out:
        ramp[-fade_out:] *= torch.linspace(1, 0, fade_out, device=chunk.device, dtype=chunk.dtype)
    return chunk * ramp


def separate(model, mix, plan, step):
    out = torch.zeros(mix.shape[0], len(SOURCES), *mix.shape[1:], device=mix.device, dtype=mix.dtype)
    for start, end, fade_in, fade_out in plan:
        out[..., start:end] += fade(model(mix[..., start:end]), fade_in, fade_out)
        step()
    return out
