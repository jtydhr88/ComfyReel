import math

import torch
import torch.nn.functional as F

RATE = 48000
WIN = 1920
HOP = 384
FFT = 2048
MELS = 60
ONE_PASS = 20 * RATE
SEGMENT = 4 * RATE
STRIDE = 3 * RATE
EDGE = (SEGMENT - STRIDE) // 2


def mel_banks(device):
    low, high = 1127.0 * math.log(1.0 + 20.0 / 700.0), 1127.0 * math.log(1.0 + RATE / 2 / 700.0)
    delta = (high - low) / (MELS + 1)
    bins = torch.arange(MELS).unsqueeze(1)
    left, center, right = (low + (bins + i) * delta for i in (0.0, 1.0, 2.0))
    mel = 1127.0 * (1.0 + RATE / FFT * torch.arange(FFT // 2) / 700.0).log()
    banks = torch.min((mel - left) / (center - left), (right - mel) / (right - center)).clamp(min=0)
    return F.pad(banks, (0, 1)).to(device)


def fbank(wave, banks, window):
    frames = wave.unfold(0, WIN, HOP)
    frames = frames + torch.randn_like(frames)
    frames = frames - frames.mean(dim=1, keepdim=True)
    frames = (frames - 0.97 * torch.cat((frames[:, :1], frames[:, :-1]), dim=1)) * window
    power = torch.fft.rfft(frames, n=FFT).abs().pow(2)
    return (power @ banks.T).clamp(min=torch.finfo(power.dtype).eps).log()


def deltas(x):
    p = torch.cat((x[:1], x[:1], x, x[-1:], x[-1:]))
    return (2 * (p[4:] - p[:-4]) + p[3:-1] - p[1:-3]) / 10


def enhance_segment(model, wave, banks, window):
    feats = fbank(wave * 32768, banks, window)
    delta = deltas(feats)
    mask = model(torch.cat((feats, delta, deltas(delta)), dim=1).unsqueeze(0))[0]
    spec = torch.stft(wave, WIN, HOP, WIN, window=window, center=False, return_complex=True)
    return torch.istft(spec * mask.T, WIN, HOP, WIN, window=window, center=False, length=wave.shape[0])


def enhance(model, wave):
    window = torch.hamming_window(WIN, periodic=False, device=wave.device)
    banks = mel_banks(wave.device)
    n = wave.shape[0]
    if n <= ONE_PASS:
        return enhance_segment(model, wave, banks, window)
    count = -(-(n - SEGMENT + EDGE) // STRIDE) + 1
    padded = F.pad(wave, (0, (count - 1) * STRIDE + SEGMENT - n))
    out = torch.empty_like(padded)
    for i in range(count):
        start = i * STRIDE
        keep = 0 if i == 0 else EDGE
        out[start + keep:start + SEGMENT - EDGE] = enhance_segment(model, padded[start:start + SEGMENT], banks, window)[keep:SEGMENT - EDGE]
    return out[:n]
