import math

import torch
import torch.nn.functional as F
from torch import nn

import comfy.ops

SOURCES = ["drums", "bass", "other", "vocals"]
RATE = 44100
NFFT = 4096
HOP = NFFT // 4


class LayerScale(nn.Module):
    def __init__(self, channels):
        super().__init__()
        self.scale = nn.Parameter(torch.empty(channels))

    def forward(self, x):
        return comfy.ops.cast_to_input(self.scale, x)[:, None] * x


def unfold(x, width, stride):
    frames = math.ceil(x.shape[-1] / stride)
    x = F.pad(x, (0, (frames - 1) * stride + width - x.shape[-1]))
    return x.as_strided(list(x.shape[:-1]) + [frames, width], list(x.stride()[:-1]) + [stride, 1])


class BLSTM(nn.Module):
    def __init__(self, dim, operations):
        super().__init__()
        self.lstm = nn.LSTM(bidirectional=True, num_layers=2, hidden_size=dim, input_size=dim)
        self.linear = operations.Linear(2 * dim, dim)

    def forward(self, x):
        B, C, T = x.shape
        y = x
        width = 200
        stride = width // 2
        framed = T > width
        if framed:
            frames = unfold(x, width, stride)
            count = frames.shape[2]
            x = frames.permute(0, 2, 1, 3).reshape(-1, C, width)
        x = self.linear(self.lstm(x.permute(2, 0, 1))[0]).permute(1, 2, 0)
        if framed:
            frames = x.reshape(B, -1, C, width)
            limit = stride // 2
            x = torch.cat([frames[:, 0, :, :-limit]] + [frames[:, k, :, limit:-limit] for k in range(1, count - 1)] + [frames[:, -1, :, limit:]], -1)[..., :T]
        return x + y


class LocalState(nn.Module):
    def __init__(self, channels, operations, heads=4, ndecay=4):
        super().__init__()
        self.heads = heads
        self.ndecay = ndecay
        self.content = operations.Conv1d(channels, channels, 1)
        self.query = operations.Conv1d(channels, channels, 1)
        self.key = operations.Conv1d(channels, channels, 1)
        self.query_decay = operations.Conv1d(channels, heads * ndecay, 1)
        self.proj = operations.Conv1d(channels, channels, 1)

    def forward(self, x):
        B, C, T = x.shape
        index = torch.arange(T, device=x.device, dtype=x.dtype)
        delta = index[:, None] - index[None, :]
        queries = self.query(x).view(B, self.heads, -1, T)
        keys = self.key(x).view(B, self.heads, -1, T)
        dots = torch.einsum("bhct,bhcs->bhts", keys, queries) / math.sqrt(keys.shape[2])
        decays = torch.arange(1, self.ndecay + 1, device=x.device, dtype=x.dtype)
        decay_q = torch.sigmoid(self.query_decay(x).view(B, self.heads, -1, T)) / 2
        dots += torch.einsum("fts,bhfs->bhts", -decays.view(-1, 1, 1) * delta.abs() / math.sqrt(self.ndecay), decay_q)
        dots.masked_fill_(torch.eye(T, device=x.device, dtype=torch.bool), -100)
        content = self.content(x).view(B, self.heads, -1, T)
        result = torch.einsum("bhts,bhct->bhcs", torch.softmax(dots, dim=2), content)
        return x + self.proj(result.reshape(B, -1, T))


class DConv(nn.Module):
    def __init__(self, channels, deep, operations):
        super().__init__()
        hidden = channels // 4
        self.layers = nn.ModuleList()
        for d in range(2):
            mods = [
                operations.Conv1d(channels, hidden, 3, dilation=2 ** d, padding=2 ** d),
                operations.GroupNorm(1, hidden),
                nn.GELU(),
                operations.Conv1d(hidden, 2 * channels, 1),
                operations.GroupNorm(1, 2 * channels),
                nn.GLU(1),
                LayerScale(channels),
            ]
            if deep:
                mods[3:3] = [BLSTM(hidden, operations), LocalState(hidden, operations)]
            self.layers.append(nn.Sequential(*mods))

    def forward(self, x):
        for layer in self.layers:
            x = x + layer(x)
        return x


class EncLayer(nn.Module):
    def __init__(self, chin, chout, kernel, stride, freq, pad, norm, operations, empty=False):
        super().__init__()
        self.freq = freq
        self.stride = stride
        self.empty = empty
        pad = kernel // 4 if pad else 0
        conv = operations.Conv2d if freq else operations.Conv1d
        if freq:
            kernel, stride, pad = [kernel, 1], [stride, 1], [pad, 0]
        self.conv = conv(chin, chout, kernel, stride, pad)
        self.norm1 = operations.GroupNorm(4, chout) if norm else nn.Identity()
        if empty:
            self.rewrite = nn.Identity()
            self.norm2 = nn.Identity()
            self.dconv = nn.Identity()
        else:
            self.rewrite = conv(chout, 2 * chout, 1, 1, 0)
            self.norm2 = operations.GroupNorm(4, 2 * chout) if norm else nn.Identity()
            self.dconv = DConv(chout, norm, operations)

    def forward(self, x, inject=None):
        if not self.freq:
            if x.dim() == 4:
                x = x.view(x.shape[0], -1, x.shape[-1])
            x = F.pad(x, (0, -x.shape[-1] % self.stride))
        y = self.conv(x)
        if self.empty:
            return y
        if inject is not None:
            y = y + (inject[:, :, None] if inject.dim() == 3 and y.dim() == 4 else inject)
        y = F.gelu(self.norm1(y))
        if self.freq:
            B, C, Fr, T = y.shape
            y = self.dconv(y.permute(0, 2, 1, 3).reshape(-1, C, T)).view(B, Fr, C, T).permute(0, 2, 1, 3)
        else:
            y = self.dconv(y)
        return F.glu(self.norm2(self.rewrite(y)), dim=1)


class DecLayer(nn.Module):
    def __init__(self, chin, chout, kernel, stride, freq, pad, norm, last, operations, empty=False):
        super().__init__()
        self.pad = (kernel - stride) // 2 if pad else 0
        self.last = last
        self.freq = freq
        self.chin = chin
        self.empty = empty
        conv, conv_tr = (operations.Conv2d, operations.ConvTranspose2d) if freq else (operations.Conv1d, operations.ConvTranspose1d)
        if freq:
            kernel, stride = [kernel, 1], [stride, 1]
        self.conv_tr = conv_tr(chin, chout, kernel, stride)
        self.norm2 = operations.GroupNorm(4, chout) if norm else nn.Identity()
        if empty:
            self.rewrite = nn.Identity()
            self.norm1 = nn.Identity()
        else:
            self.rewrite = conv(chin, 2 * chin, 3, 1, 1)
            self.norm1 = operations.GroupNorm(4, 2 * chin) if norm else nn.Identity()

    def forward(self, x, skip, length):
        if self.freq and x.dim() == 3:
            x = x.view(x.shape[0], self.chin, -1, x.shape[-1])
        y = x if self.empty else F.glu(self.norm1(self.rewrite(x + skip)), dim=1)
        z = self.norm2(self.conv_tr(y))
        if self.freq:
            if self.pad:
                z = z[..., self.pad:-self.pad, :]
        else:
            z = z[..., self.pad:self.pad + length]
        return (z if self.last else F.gelu(z)), y


class HDemucs(nn.Module):
    def __init__(self, operations):
        super().__init__()
        self.freq_encoder = nn.ModuleList()
        self.freq_decoder = nn.ModuleList()
        self.time_encoder = nn.ModuleList()
        self.time_decoder = nn.ModuleList()
        chin, chin_z, chout, chout_z, freqs = 2, 4, 48, 48, NFFT // 2
        for index in range(6):
            norm = index >= 4
            freq = freqs > 1
            kernel, stride = (8, 4) if freq else (4, 2)
            last_freq = freq and freqs <= kernel
            if last_freq:
                kernel = freqs
                chout = chout_z = max(chout, chout_z)
            self.freq_encoder.append(EncLayer(chin_z, chout_z, kernel, stride, freq, not last_freq, norm, operations))
            if freq:
                self.time_encoder.append(EncLayer(chin, chout, 8, 4, False, True, norm, operations, empty=last_freq))
            if index == 0:
                chin = 2 * len(SOURCES)
                chin_z = chin * 2
            self.freq_decoder.insert(0, DecLayer(chout_z, chin_z, kernel, stride, freq, not last_freq, norm, index == 0, operations))
            if freq:
                self.time_decoder.insert(0, DecLayer(chout, chin, 8, 4, False, True, norm, index == 0, operations, empty=last_freq))
            chin, chin_z, chout, chout_z = chout, chout_z, chout * 2, chout_z * 2
            if freq:
                freqs = 1 if freqs <= kernel else freqs // stride
            if index == 0:
                self.freq_emb = nn.Module()
                self.freq_emb.embedding = operations.Embedding(freqs, chin_z)

    def spec(self, x):
        frames = math.ceil(x.shape[-1] / HOP)
        pad = HOP // 2 * 3
        right = pad + frames * HOP - x.shape[-1]
        if x.shape[-1] <= max(pad, right):
            x = F.pad(x, (0, max(pad, right) - x.shape[-1] + 1))
        x = F.pad(x, (pad, right), mode="reflect")
        shape = x.shape[:-1]
        z = torch.stft(x.reshape(-1, x.shape[-1]), NFFT, HOP, window=torch.hann_window(NFFT, device=x.device, dtype=x.dtype), normalized=True, center=True, return_complex=True, pad_mode="reflect")
        return z.view(*shape, *z.shape[-2:])[..., :-1, 2:2 + frames]

    def ispec(self, z, length):
        z = F.pad(F.pad(z, [0, 0, 0, 1]), [2, 2])
        pad = HOP // 2 * 3
        shape = z.shape[:-2]
        x = torch.istft(z.reshape(-1, *z.shape[-2:]), NFFT, HOP, window=torch.hann_window(NFFT, device=z.device, dtype=z.real.dtype), normalized=True, length=HOP * math.ceil(length / HOP) + 2 * pad, center=True)
        return x.view(*shape, -1)[..., pad:pad + length]

    def forward(self, mix):
        length = mix.shape[-1]
        z = self.spec(mix)
        B, C, Fq, T = z.shape
        x = torch.view_as_real(z).permute(0, 1, 4, 2, 3).reshape(B, C * 2, Fq, T)
        mean = x.mean(dim=(1, 2, 3), keepdim=True)
        std = x.std(dim=(1, 2, 3), keepdim=True)
        x = (x - mean) / (1e-5 + std)
        meant = mix.mean(dim=(1, 2), keepdim=True)
        stdt = mix.std(dim=(1, 2), keepdim=True)
        xt = (mix - meant) / (1e-5 + stdt)
        saved, saved_t, lengths, lengths_t = [], [], [], []
        for index, encode in enumerate(self.freq_encoder):
            lengths.append(x.shape[-1])
            inject = None
            if index < len(self.time_encoder):
                lengths_t.append(xt.shape[-1])
                tenc = self.time_encoder[index]
                xt = tenc(xt)
                if tenc.empty:
                    inject = xt
                else:
                    saved_t.append(xt)
            x = encode(x, inject)
            if index == 0:
                emb = comfy.ops.cast_to_input(self.freq_emb.embedding.weight, x) * 10
                x = x + 0.2 * emb.t()[None, :, :, None].expand_as(x)
            saved.append(x)
        x = torch.zeros_like(x)
        xt = torch.zeros_like(x)
        offset = len(self.freq_decoder) - len(self.time_decoder)
        for index, decode in enumerate(self.freq_decoder):
            x, pre = decode(x, saved.pop(-1), lengths.pop(-1))
            if index >= offset:
                tdec = self.time_decoder[index - offset]
                if tdec.empty:
                    xt, _ = tdec(pre[:, :, 0], None, lengths_t.pop(-1))
                else:
                    xt, _ = tdec(xt, saved_t.pop(-1), lengths_t.pop(-1))
        x = x.view(B, len(SOURCES), -1, Fq, T) * std[:, None] + mean[:, None]
        x = torch.view_as_complex(x.view(B, len(SOURCES), -1, 2, Fq, T).permute(0, 1, 2, 4, 5, 3).contiguous())
        return xt.view(B, len(SOURCES), -1, length) * stdt[:, None] + meant[:, None] + self.ispec(x, length)
