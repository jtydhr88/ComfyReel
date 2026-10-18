from fractions import Fraction

import av
import numpy as np
import torch

ROBOT = "real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75"

EFFECTS = {
    "none": [],
    "spacious_echo": [("apad", "pad_dur=1.5"), ("aecho", "1:0.9:300|600:0.45|0.25")],
    "auditorium_echo": [("highpass", "f=180"), ("lowpass", "f=7000"), ("apad", "pad_dur=1"), ("aecho", "1:0.8:35|60|95|140:0.4|0.32|0.25|0.18")],
    "lofi_telephone": [("highpass", "f=300"), ("highpass", "f=300"), ("lowpass", "f=3400"), ("lowpass", "f=3400"), ("acrusher", "bits=6:mix=0.4"), ("volume", "1.4")],
    "robotic": [("afftfilt", ROBOT), ("volume", "3")],
}


def chain(rate: int, pitch: int, intensity: int, timbre: int, effect: str) -> list[tuple[str, str]]:
    p, i, m = pitch / 100, intensity / 100, timbre / 100
    steps = []
    if p:
        k = 2 ** (2 * p / 12)
        steps += [("asetrate", str(round(rate * k))), ("aresample", str(rate)), ("atempo", f"{1 / k:.6f}")]
        steps += [("equalizer", f"f=200:t=o:w=2:g={-4 * p:.2f}"), ("equalizer", f"f=4000:t=o:w=2:g={4 * p:.2f}")]
    if i < 0:
        steps += [("acompressor", f"threshold=0.1:ratio={1 - 5 * i:.2f}:attack=5:release=80:makeup={1 - 2 * i:.2f}"), ("equalizer", f"f=2500:t=o:w=1.5:g={-5 * i:.2f}")]
    elif i > 0:
        steps += [("lowpass", f"f={16000 - 10000 * i:.0f}"), ("equalizer", f"f=2500:t=o:w=1.5:g={-5 * i:.2f}"), ("volume", f"{1 - 0.3 * i:.3f}")]
    if m:
        steps += [("equalizer", f"f=180:t=o:w=1.5:g={-6 * m:.2f}"), ("equalizer", f"f=6500:t=o:w=1.5:g={6 * m:.2f}")]
    return steps + EFFECTS[effect]


def run(samples: np.ndarray, rate: int, steps: list[tuple[str, str]]) -> np.ndarray:
    graph = av.filter.Graph()
    source = graph.add_abuffer(format="flt", sample_rate=rate, layout="mono", time_base=Fraction(1, rate))
    node = source
    for name, args in steps:
        stage = graph.add(name, args)
        node.link_to(stage)
        node = stage
    sink = graph.add("abuffersink")
    node.link_to(sink)
    graph.configure()
    frame = av.AudioFrame.from_ndarray(np.ascontiguousarray(samples[None], dtype=np.float32), format="flt", layout="mono")
    frame.sample_rate, frame.pts, frame.time_base = rate, 0, Fraction(1, rate)
    source.push(frame)
    source.push(None)
    parts = []
    while True:
        try:
            parts.append(sink.pull().to_ndarray().reshape(-1))
        except (av.error.BlockingIOError, av.error.EOFError):
            break
    return np.concatenate(parts) if parts else samples[:0]


class ReelVoiceEffect:
    @classmethod
    def INPUT_TYPES(cls):
        level = ("INT", {"default": 0, "min": -100, "max": 100})
        return {"required": {"audio": ("AUDIO",), "pitch": level, "intensity": level, "timbre": level, "effect": (list(EFFECTS),)}}

    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "apply"
    CATEGORY = "ComfyReel"

    def apply(self, audio, pitch, intensity, timbre, effect):
        rate = audio["sample_rate"]
        steps = chain(rate, pitch, intensity, timbre, effect)
        if not steps:
            return (audio,)
        wave = audio["waveform"]
        out = [run(channel.float().cpu().numpy(), rate, steps) for channel in wave.flatten(0, 1)]
        size = min(len(c) for c in out)
        waveform = torch.from_numpy(np.clip(np.stack([c[:size] for c in out]), -1, 1)).unflatten(0, wave.shape[:2])
        return ({"waveform": waveform, "sample_rate": rate},)


NODE_CLASS_MAPPINGS = {"ComfyReelVoiceEffect": ReelVoiceEffect}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelVoiceEffect": "ComfyReel Voice Effect"}
