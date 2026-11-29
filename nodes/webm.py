import math
import os
from fractions import Fraction

import av

import comfy.model_management
import folder_paths

AUDIO_RATE = 48000


def write_webm(path, images, fps, crf, audio=None):
    """Frames as a VP9 WEBM, with their alpha as transparency when they have one, and the sound as Opus."""
    alpha = images.shape[-1] == 4
    with av.open(path, mode="w") as out:
        video = out.add_stream("libvpx-vp9", rate=Fraction(round(fps * 1000), 1000))
        video.width, video.height = images.shape[2], images.shape[1]
        video.pix_fmt = "yuva420p" if alpha else "yuv420p"
        video.bit_rate = 0
        video.options = {"crf": str(int(crf))}
        sound = None
        if audio is not None:
            rate = int(audio["sample_rate"])
            wave = audio["waveform"][0, :, :math.ceil(rate / fps * images.shape[0])]
            layout = {1: "mono", 2: "stereo"}.get(wave.shape[0], "stereo")
            sound = (out.add_stream("libopus", rate=AUDIO_RATE, layout=layout), wave[:2], rate, layout)
        for frame in images:
            comfy.model_management.throw_exception_if_processing_interrupted()
            pixels = (frame[..., :4 if alpha else 3] * 255).clamp(0, 255).byte().cpu().numpy()
            out.mux(video.encode(av.VideoFrame.from_ndarray(pixels, format="rgba" if alpha else "rgb24")))
        out.mux(video.encode(None))
        if sound is not None:
            stream, wave, rate, layout = sound
            frame = av.AudioFrame.from_ndarray(wave.float().cpu().contiguous().numpy(), format="fltp", layout=layout)
            frame.sample_rate, frame.pts = rate, 0
            resampler = av.audio.resampler.AudioResampler(format="fltp", layout=layout, rate=AUDIO_RATE)
            for part in [*resampler.resample(frame), *resampler.resample(None)]:
                out.mux(stream.encode(part))
            out.mux(stream.encode(None))


class ReelSaveWebm:
    """Saves frames as a WEBM that keeps their transparency, with the clip's sound."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "RGBA frames keep their alpha as transparency."}),
                "fps": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 1000.0, "step": 0.01}),
                "crf": ("INT", {"default": 20, "min": 0, "max": 63}),
                "filename_prefix": ("STRING", {"default": "comfyreel/video"}),
            },
            "optional": {"audio": ("AUDIO",)},
        }

    RETURN_TYPES = ()
    OUTPUT_NODE = True
    FUNCTION = "save"
    CATEGORY = "ComfyReel"

    def save(self, images, fps, crf, filename_prefix, audio=None):
        folder, name, counter, subfolder, _ = folder_paths.get_save_image_path(filename_prefix, folder_paths.get_output_directory())
        file = f"{name}_{counter:05}_.webm"
        write_webm(os.path.join(folder, file), images, fps, crf, audio)
        return {"ui": {"images": [{"filename": file, "subfolder": subfolder, "type": "output"}], "animated": (True,)}}


NODE_CLASS_MAPPINGS = {"ComfyReelSaveWebm": ReelSaveWebm}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelSaveWebm": "ComfyReel Save WEBM"}
