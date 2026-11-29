import torch

WINDOW_S = 0.4
SILENCE_DB = -60.0


def _db(x: torch.Tensor) -> torch.Tensor:
    return 20 * torch.log10(x.clamp_min(1e-9))


def level_db(waveform: torch.Tensor, sample_rate: int) -> float:
    """Loudness of the sounding parts: the RMS of 0.4 s windows, leaving out windows quieter than -60 dBFS (silence)."""
    mono = waveform.float().mean(dim=-2).reshape(-1)
    size = max(1, int(sample_rate * WINDOW_S))
    usable = mono[: mono.numel() // size * size].reshape(-1, size) if mono.numel() >= size else mono.reshape(1, -1)
    rms = usable.pow(2).mean(dim=-1).sqrt()
    loud = rms[_db(rms) > SILENCE_DB]
    if not loud.numel():
        return SILENCE_DB
    return float(_db(loud.pow(2).mean().sqrt()))


class ReelLoudness:
    """Brings generated audio to a set loudness (RMS of its sounding parts), with its peaks kept under a ceiling."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "audio": ("AUDIO",),
                "target_db": ("FLOAT", {"default": -20.0, "min": -40.0, "max": -6.0, "step": 0.5}),
                "peak_db": ("FLOAT", {"default": -1.0, "min": -12.0, "max": 0.0, "step": 0.5}),
            }
        }

    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "normalize"
    CATEGORY = "ComfyReel"

    def normalize(self, audio, target_db, peak_db):
        waveform, rate = audio["waveform"], audio["sample_rate"]
        level = level_db(waveform, rate)
        if level <= SILENCE_DB:
            return (audio,)
        gain = 10 ** ((target_db - level) / 20)
        peak = float(waveform.abs().max())
        if peak > 0:
            gain = min(gain, 10 ** (peak_db / 20) / peak)
        return ({"waveform": waveform * gain, "sample_rate": rate},)


NODE_CLASS_MAPPINGS = {"ComfyReelLoudness": ReelLoudness}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelLoudness": "ComfyReel Loudness"}
