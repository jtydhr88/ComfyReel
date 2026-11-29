import av
import torch

from ComfyReel.nodes.webm import ReelSaveWebm


def tone(seconds, rate=44100):
    t = torch.arange(int(seconds * rate)) / rate
    return {"waveform": torch.sin(2 * torch.pi * 440 * t).repeat(1, 2, 1), "sample_rate": rate}


def test_saves_transparent_frames_with_the_sound(tmp_path):
    frames = torch.rand(12, 32, 48, 4)
    frames[..., 3] = (torch.arange(48) < 24).float()
    ui = ReelSaveWebm().save(frames, 24.0, 20, "comfyreel/matting", tone(0.5))["ui"]
    saved = ui["images"][0]
    assert saved["filename"].endswith(".webm") and ui["animated"] == (True,)
    with av.open(str(tmp_path / "output" / saved["subfolder"] / saved["filename"])) as f:
        video, audio = f.streams.video[0], f.streams.audio[0]
        assert (video.codec_context.name, video.width, video.height) == ("vp9", 48, 32)
        assert video.metadata.get("alpha_mode") == "1"
        assert audio.codec_context.name == "opus" and audio.rate == 48000
        assert sum(1 for _ in f.decode(video=0)) == 12


def test_saves_opaque_frames_without_sound(tmp_path):
    ui = ReelSaveWebm().save(torch.rand(5, 16, 16, 3), 30.0, 30, "comfyreel/x")["ui"]
    saved = ui["images"][0]
    with av.open(str(tmp_path / "output" / saved["subfolder"] / saved["filename"])) as f:
        assert len(f.streams.audio) == 0
        assert f.streams.video[0].metadata.get("alpha_mode") is None
