from .vendor.torchaudio_ports.vocoder import stretch


class ReelSpeed:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"audio": ("AUDIO",), "rate": ("FLOAT", {"default": 1.0, "min": 0.1, "max": 10.0, "step": 0.01})}}

    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "speed"
    CATEGORY = "ComfyReel"

    def speed(self, audio, rate):
        return ({"waveform": stretch(audio["waveform"], rate), "sample_rate": audio["sample_rate"]},)


NODE_CLASS_MAPPINGS = {"ComfyReelSpeed": ReelSpeed}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelSpeed": "ComfyReel Audio Speed"}
