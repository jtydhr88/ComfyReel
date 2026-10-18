import os

import torch

import comfy.model_management
import comfy.model_patcher
import comfy.ops
import comfy.utils
import folder_paths
from comfy.audio import resample

from .vendor.mossformer2.enhance import RATE, enhance
from .vendor.mossformer2.model import MossFormer2SE

folder_paths.folder_names_and_paths.setdefault("speech_enhance", ([os.path.join(folder_paths.models_dir, "speech_enhance")], folder_paths.supported_pt_extensions))


class ReelDenoise:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"audio": ("AUDIO",), "model_name": (folder_paths.get_filename_list("speech_enhance"),)}}

    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "denoise"
    CATEGORY = "ComfyReel"

    def denoise(self, audio, model_name):
        model = MossFormer2SE(comfy.ops.disable_weight_init)
        model.load_state_dict(comfy.utils.load_torch_file(folder_paths.get_full_path_or_raise("speech_enhance", model_name), safe_load=True))
        patcher = comfy.model_patcher.CoreModelPatcher(model, load_device=comfy.model_management.get_torch_device(), offload_device=comfy.model_management.unet_offload_device())
        comfy.model_management.load_models_gpu([patcher], memory_required=512 * 1024 ** 2, force_full_load=True)
        wave = resample(audio["waveform"].to(patcher.load_device), audio["sample_rate"], RATE)
        bar = comfy.utils.ProgressBar(wave.shape[0] * wave.shape[1])
        out = []
        for channel in wave.flatten(0, 1):
            comfy.model_management.throw_exception_if_processing_interrupted()
            out.append(enhance(model, channel))
            bar.update(1)
        waveform = torch.stack(out).unflatten(0, wave.shape[:2]).to(comfy.model_management.intermediate_device())
        return ({"waveform": waveform, "sample_rate": RATE},)


NODE_CLASS_MAPPINGS = {"ComfyReelDenoise": ReelDenoise}
NODE_DISPLAY_NAME_MAPPINGS = {"ComfyReelDenoise": "ComfyReel Speech Denoise"}
