import torch

from ComfyReel.nodes.frames import ReelFrameRate, ReelReverseFrames, rate_indices


def numbered(n):
    return torch.arange(n, dtype=torch.float32).reshape(n, 1, 1, 1).expand(n, 2, 3, 3).clone()


def test_30_fps_read_at_24_drops_every_fifth_frame_and_keeps_the_length():
    (out, count) = ReelFrameRate().resample(numbered(75), 30.0, 24.0)
    assert count == 60
    assert out[:6, 0, 0, 0].tolist() == [0, 1, 2, 3, 5, 6]
    assert out[-1, 0, 0, 0].item() == 73


def test_16_fps_read_at_24_repeats_frames():
    assert rate_indices(8, 16, 24) == [0, 0, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7]


def test_a_few_frames_keep_their_share_of_the_clip():
    assert len(rate_indices(6, 30, 24)) == 5
    assert rate_indices(1, 30, 24) == [0]


def test_same_rate_passes_the_frames_through():
    frames = numbered(10)
    (out, count) = ReelFrameRate().resample(frames, 24.0, 24.0)
    assert out is frames and count == 10


def test_ntsc_rate_close_to_the_target_keeps_almost_every_frame():
    idx = rate_indices(120, 30000 / 1001, 30)
    assert len(idx) == 121 and idx[:3] == [0, 0, 1] and idx[-1] == 119


def test_reverse_puts_the_last_frame_first():
    (out,) = ReelReverseFrames().reverse(numbered(4))
    assert out[:, 0, 0, 0].tolist() == [3, 2, 1, 0]
