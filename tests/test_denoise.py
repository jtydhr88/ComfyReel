from __future__ import annotations

import pytest
import torch

from ComfyReel.nodes.vendor.mossformer2 import enhance


def passthrough(feats):
    assert feats.shape[-1] == 180
    return torch.ones(1, feats.shape[1], enhance.WIN // 2 + 1)


@pytest.mark.parametrize("seconds", [3, 20, 25.5, 31])
def test_unit_mask_reconstructs_the_input(seconds):
    wave = torch.randn(int(seconds * enhance.RATE)) * 0.1
    out = enhance.enhance(passthrough, wave)
    assert out.shape == wave.shape
    torch.testing.assert_close(out[:-enhance.WIN], wave[:-enhance.WIN], atol=1e-4, rtol=0)


def test_deltas_match_the_regression_formula():
    x = torch.arange(10, dtype=torch.float32).unsqueeze(1) ** 2
    d = enhance.deltas(x)[:, 0]
    assert d[5].item() == pytest.approx(sum(k * (5 + k) ** 2 for k in range(-2, 3)) / 10)
    assert d[0].item() == pytest.approx((2 * 4 + 1 - 0 - 0) / 10)
