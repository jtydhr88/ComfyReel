import asyncio
import json
import os
import struct

import folder_paths
from aiohttp import web

from ._common import routes


def model_paths() -> dict[str, str]:
    paths: dict[str, str] = {}
    for folder, (_, extensions) in folder_paths.folder_names_and_paths.items():
        if folder_paths.supported_pt_extensions.isdisjoint(extensions):
            continue
        names = folder_paths.get_filename_list(folder)
        root = {n for n in names if os.path.basename(n) == n}
        for name in names:
            base = os.path.basename(name.replace("\\", "/"))
            if base != name and base not in root:
                paths.setdefault(base, name)
    return paths


def model_dir_files(name: str) -> list[str]:
    root = folder_paths.models_dir
    if name not in os.listdir(root) or not os.path.isdir(os.path.join(root, name)):
        return []
    return sorted(os.listdir(os.path.join(root, name)))


@routes.get("/comfyreel/model-paths")
async def get_model_paths(request: web.Request) -> web.Response:
    return web.json_response(model_paths())


@routes.get("/comfyreel/model-dir/{name}")
async def get_model_dir(request: web.Request) -> web.Response:
    return web.json_response(model_dir_files(request.match_info["name"]))


LORA_KEYS = ("modelspec.architecture", "ss_base_model_version", "ss_sd_model_name", "base_model")
_HEADER_MAX = 16 * 1024 * 1024
_lora_fields: dict[tuple[str, float], dict | None] = {}


def lora_fields(meta: object) -> dict | None:
    """The metadata fields that name a LoRA's base model; None when the file carries no metadata."""
    return {k: v for k, v in meta.items() if k in LORA_KEYS and isinstance(v, str)} if isinstance(meta, dict) else None


def _read_lora(path: str) -> dict | None:
    if not path.endswith(".safetensors"):
        return None
    try:
        with open(path, "rb") as f:
            size = struct.unpack("<Q", f.read(8))[0]
            header = json.loads(f.read(size)) if size <= _HEADER_MAX else {}
    except (OSError, ValueError, struct.error):
        return None
    return lora_fields(header.get("__metadata__")) if isinstance(header, dict) else None


def local_loras() -> list[dict]:
    out = []
    for name in folder_paths.get_filename_list("loras"):
        path = folder_paths.get_full_path("loras", name)
        try:
            key = (path, os.path.getmtime(path))
        except (OSError, TypeError):
            out.append({"name": name, "meta": None})
            continue
        if key not in _lora_fields:
            _lora_fields[key] = _read_lora(path)
        out.append({"name": name, "meta": _lora_fields[key]})
    return out


@routes.get("/comfyreel/loras")
async def get_loras(request: web.Request) -> web.Response:
    return web.json_response(await asyncio.to_thread(local_loras))
