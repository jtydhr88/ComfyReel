import torch
import torch.nn.functional as F
from torch import nn

import comfy.ops
from comfy.ldm.flux.math import apply_rope1

GROUP = 256


class ScaleNorm(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale = dim ** -0.5
        self.g = nn.Parameter(torch.empty(1))

    def forward(self, x):
        norm = torch.linalg.vector_norm(x, dim=-1, keepdim=True) * self.scale
        return x / norm.clamp(min=1e-5) * comfy.ops.cast_to_input(self.g, x)


class DepthwiseConv(nn.Module):
    def __init__(self, dim, operations):
        super().__init__()
        self.conv = operations.Conv1d(dim, dim, 17, padding=8, groups=dim, bias=False)

    def forward(self, x):
        return self.conv(x)


class ConvModule(nn.Module):
    def __init__(self, dim, operations):
        super().__init__()
        self.sequential = nn.Sequential(nn.Identity(), DepthwiseConv(dim, operations))

    def forward(self, x):
        return x + self.sequential(x.transpose(1, 2)).transpose(1, 2)


class FFConvM(nn.Module):
    def __init__(self, dim_in, dim_out, norm, operations):
        super().__init__()
        self.mdl = nn.Sequential(norm, operations.Linear(dim_in, dim_out), nn.SiLU(), ConvModule(dim_out, operations))

    def forward(self, x):
        return self.mdl(x)


class OffsetScale(nn.Module):
    def __init__(self, dim, heads):
        super().__init__()
        self.gamma = nn.Parameter(torch.empty(heads, dim))
        self.beta = nn.Parameter(torch.empty(heads, dim))

    def forward(self, x):
        return x.unsqueeze(-2) * comfy.ops.cast_to_input(self.gamma, x) + comfy.ops.cast_to_input(self.beta, x)


class Rotary(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.freqs = nn.Parameter(torch.empty(dim // 2))

    def forward(self, n, x):
        angles = torch.arange(n, device=x.device, dtype=torch.float32)[:, None] * comfy.ops.cast_to_input(self.freqs, x).float()
        cos, sin = angles.cos(), angles.sin()
        return torch.stack((cos, -sin, sin, cos), dim=-1).unflatten(-1, (2, 2))[None, None]


class FlashLayer(nn.Module):
    def __init__(self, dim, rotary, operations, query_key_dim=128, expansion=4):
        super().__init__()
        self.rotary_pos_emb = rotary
        self.to_hidden = FFConvM(dim, dim * expansion, ScaleNorm(dim), operations)
        self.to_qk = FFConvM(dim, query_key_dim, ScaleNorm(dim), operations)
        self.qk_offset_scale = OffsetScale(query_key_dim, heads=4)
        self.to_out = FFConvM(dim * 2, dim, ScaleNorm(dim * 2), operations)

    def forward(self, x):
        n = x.shape[1]
        shift, keep = x.chunk(2, dim=-1)
        shifted = torch.cat((F.pad(shift, (0, 0, 1, -1)), keep), dim=-1)
        v, u = self.to_hidden(shifted).chunk(2, dim=-1)
        qk = self.qk_offset_scale(self.to_qk(shifted)).transpose(1, 2)
        pe = self.rotary_pos_emb(n, qk)
        rot = self.rotary_pos_emb.freqs.shape[0] * 2
        qk = torch.cat((apply_rope1(qk[..., :rot].contiguous(), pe), qk[..., rot:]), dim=-1)
        quad_q, lin_q, quad_k, lin_k = qk.unbind(1)
        vu = torch.cat((v, u), dim=-1)
        lin = lin_q @ (lin_k.transpose(1, 2) @ vu / n)
        pad = -n % GROUP
        quad_q, quad_k, grouped = (F.pad(t, (0, 0, 0, pad)).unflatten(1, (-1, GROUP)) for t in (quad_q, quad_k, vu))
        attn = F.relu(quad_q @ quad_k.transpose(-1, -2) / GROUP) ** 2
        att_v, att_u = ((attn @ grouped).flatten(1, 2)[:, :n] + lin).chunk(2, dim=-1)
        return x + self.to_out(att_u * v * torch.sigmoid(att_v * u))


class UniDeepFsmn(nn.Module):
    def __init__(self, dim, operations, lorder=20):
        super().__init__()
        self.linear = operations.Linear(dim, dim)
        self.project = operations.Linear(dim, dim, bias=False)
        self.conv1 = operations.Conv2d(dim, dim, (2 * lorder - 1, 1), padding=(lorder - 1, 0), groups=dim, bias=False)

    def forward(self, x):
        p = self.project(F.relu(self.linear(x)))
        return x + p + self.conv1(p.transpose(1, 2).unsqueeze(-1)).squeeze(-1).transpose(1, 2)


class GatedFsmn(nn.Module):
    def __init__(self, dim, operations):
        super().__init__()
        self.to_u = FFConvM(dim, dim, operations.LayerNorm(dim), operations)
        self.to_v = FFConvM(dim, dim, operations.LayerNorm(dim), operations)
        self.fsmn = UniDeepFsmn(dim, operations)

    def forward(self, x):
        return self.to_v(x) * self.fsmn(self.to_u(x)) + x


class GatedFsmnBlock(nn.Module):
    def __init__(self, dim, operations, inner=256):
        super().__init__()
        self.conv1 = nn.Sequential(operations.Conv1d(dim, inner, 1), nn.PReLU())
        self.norm1 = operations.LayerNorm(inner)
        self.gated_fsmn = GatedFsmn(inner, operations)
        self.norm2 = operations.LayerNorm(inner)
        self.conv2 = operations.Conv1d(inner, dim, 1)

    def forward(self, x):
        y = self.norm1(self.conv1(x.transpose(1, 2)).transpose(1, 2))
        y = self.norm2(self.gated_fsmn(y))
        return self.conv2(y.transpose(1, 2)).transpose(1, 2) + x


class MossformerBlock(nn.Module):
    def __init__(self, dim, depth, operations):
        super().__init__()
        rotary = Rotary(32)
        self.fsmn = nn.ModuleList([GatedFsmnBlock(dim, operations) for _ in range(depth)])
        self.layers = nn.ModuleList([FlashLayer(dim, rotary, operations) for _ in range(depth)])

    def forward(self, x):
        for flash, fsmn in zip(self.layers, self.fsmn):
            x = fsmn(flash(x))
        return x


class MossFormerM(nn.Module):
    def __init__(self, dim, depth, operations):
        super().__init__()
        self.mossformerM = MossformerBlock(dim, depth, operations)
        self.norm = operations.LayerNorm(dim, eps=1e-6)

    def forward(self, x):
        return self.norm(self.mossformerM(x))


class ComputationBlock(nn.Module):
    def __init__(self, dim, depth, operations):
        super().__init__()
        self.intra_mdl = MossFormerM(dim, depth, operations)
        self.intra_norm = operations.GroupNorm(1, dim, eps=1e-8)

    def forward(self, x):
        return self.intra_norm(self.intra_mdl(x.transpose(1, 2)).transpose(1, 2)) + x


class SinusoidalEmbedding(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale = nn.Parameter(torch.empty(1))
        self.register_buffer("inv_freq", torch.empty(dim // 2))

    def forward(self, n, x):
        t = torch.arange(n, device=x.device, dtype=torch.float32)[:, None] * comfy.ops.cast_to_input(self.inv_freq, x).float()
        return (torch.cat((t.sin(), t.cos()), dim=-1) * comfy.ops.cast_to_input(self.scale, x)).to(x.dtype)


class MaskNet(nn.Module):
    def __init__(self, operations, in_channels=180, channels=512, out_channels=961, depth=24):
        super().__init__()
        self.norm = operations.GroupNorm(1, in_channels, eps=1e-8)
        self.conv1d_encoder = operations.Conv1d(in_channels, channels, 1, bias=False)
        self.pos_enc = SinusoidalEmbedding(channels)
        self.mdl = ComputationBlock(channels, depth, operations)
        self.conv1d_out = operations.Conv1d(channels, channels * 2, 1)
        self.conv1_decoder = operations.Conv1d(channels, out_channels, 1, bias=False)
        self.prelu = nn.PReLU()
        self.output = nn.Sequential(operations.Conv1d(channels, channels, 1), nn.Tanh())
        self.output_gate = nn.Sequential(operations.Conv1d(channels, channels, 1), nn.Sigmoid())

    def forward(self, x):
        x = self.conv1d_encoder(self.norm(x))
        x = x + self.pos_enc(x.shape[-1], x).transpose(0, 1)
        x = self.conv1d_out(self.prelu(self.mdl(x)))[:, :x.shape[1]]
        return F.relu(self.conv1_decoder(self.output(x) * self.output_gate(x))).transpose(1, 2)


class MossFormer2SE(nn.Module):
    def __init__(self, operations):
        super().__init__()
        self.mossformer = MaskNet(operations)

    def forward(self, fbank):
        return self.mossformer(fbank.transpose(1, 2))
