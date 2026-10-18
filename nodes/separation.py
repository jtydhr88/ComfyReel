import os

import comfy.model_management
import comfy.model_patcher
import comfy.ops
import comfy.utils
import folder_paths
from comfy.audio import resample

from .vendor.torchaudio_ports.hdemucs import RATE, SOURCES, HDemucs
from .vendor.torchaudio_ports.separate import separate, windows

folder_paths.folder_names_and_paths.setdefault("audio_separation", ([os.path.join(folder_paths.models_dir, "audio_separation")], folder_paths.supported_pt_extensions))

OUTPUTS = ("bass", "drums", "other", "vocals")


def stereo(wave):
    if wave.shape[1] == 1:
        return wave.repeat(1, 2, 1)
    if wave.shape[1] > 2:
        return wave[:, :2].mean(1, keepdim=True).repeat(1, 2, 1)
    return wave


class ReelSeparate:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"audio": ("AUDIO",), "model_name": (folder_paths.get_filename_list("audio_separation"),)}}

    RETURN_TYPES = ("AUDIO",) * len(OUTPUTS)
    RETURN_NAMES = OUTPUTS
    FUNCTION = "separate"
    CATEGORY = "ComfyReel"

    def separate(self, audio, model_name):
        model = HDemucs(comfy.ops.disable_weight_init)
        model.load_state_dict(comfy.utils.load_torch_file(folder_paths.get_full_path_or_raise("audio_separation", model_name), safe_load=True))
        patcher = comfy.model_patcher.CoreModelPatcher(model, load_device=comfy.model_management.get_torch_device(), offload_device=comfy.model_management.unet_offload_device())
        comfy.model_management.load_models_gpu([patcher], memory_required=1024 ** 3, force_full_load=True)
        mix = stereo(resample(audio["waveform"].to(patcher.load_device), audio["sample_rate"], RATE))
        ref = mix.mean(1)
        mean = ref.mean(-1)[:, None, None]
        std = ref.std(-1)[:, None, None]
        plan = windows(mix.shape[-1])
        bar = comfy.utils.ProgressBar(len(plan))

        def step():
            comfy.model_management.throw_exception_if_processing_interrupted()
            bar.update(1)

        stems = separate(model, (mix - mean) / std, plan, step) * std[:, None] + mean[:, None]
        stems = stems.to(comfy.model_management.intermediate_device())
        return tuple({"waveform": stems[:, SOURCES.index(name)], "sample_rate": RATE} for name in OUTPUTS)


NODE_CLASS_MAPPINGS = {"ComfyReelSeparate": ReelSeparate}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelSeparate": "ComfyReel Stem Separation"}
