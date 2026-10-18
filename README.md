# ComfyReel

A free, open-source AI film and video canvas that runs fully on your own ComfyUI: a node canvas (React + React Flow) where scripts, characters, shots, clips, music and voices are nodes, an AI Director that works on it with tools, and every image, video and audio model running locally. No account, no credits, no cloud.

Documentation with screenshots for every feature: **[comfyreel.org](https://comfyreel.org)**.

![A short film on the ComfyReel canvas: script, characters, shots, clips and the final cut](docs-site/images/canvas.webp)

## Features

- **Canvas**: text, image, video, audio, script, style, smart edit, 3D Director and reference nodes; links are references; groups with run-all, presets and storyboard grids; a storyboard view whose cards drag onto generators and the AI Director; version history, trash, ratings and cross-tab sync.
- **Generate**: Qwen Image 2.1 and Z-Image Turbo images with references, @ mentions, marks, style nodes, presets and Director Studio camera settings; MiniMax H3 video (text, image, first/last frame, all-round reference with up to 9 images, 3 videos and 3 audio clips, audio-driven, video edit, long video of 30 to 300 seconds that resumes after a reload) with camera preset tokens in the prompt and effects; prompt optimization with a review dialog.
- **Image tools**: portrait and mood (with example images), panorama with view capture, multi-angle, relight, grids and sheets, upscale (a configured node you run), expand with drag handles, inpaint, erase, remove background, crop, fill frame, edit text, mockup, element edit with named elements, layers edited on the node, grid split, annotate.
- **Video tools**: upscale, reshoot segments, extend, shot breakdown, trim with keyboard shortcuts, crop, motion capture, subtitle removal, audio and stem separation, sound-effect extraction, removal of only the named or marked object, subject modify / replace, video restyle, smart matting, creative title opening, stacked frame captures.
- **Audio**: music (ACE-Step), sound effects (Stable Audio Open), voice-over (Kokoro), voice cloning (CosyVoice 3), voice design (VoxCPM2), voice effects, pauses and non-verbal fillers, microphone recording with noise removal, trim, speed, and smart or custom split into one multi-clip node.
- **Script and storyboard**: script nodes from an outline, a story or a reference video; shot table with entity references and dialogue lines, character / scene / prop assets, a new storyboard or video group per batch; screenplays written section by section with review.
- **Smart edit**: a multi-track timeline with transitions, picture-in-picture, subtitles and animated text, AI edit, and export to MP4, Premiere XML or a CapCut draft.
- **3D Director**: mannequins, props, cameras, panoramas, splats, motion capture, keyframe animation, a code panel and a phone as a virtual camera; plus the standalone 3D Studio.
- **Characters and assets**: character studio (create from a description, an imported image or an existing character; avatar, face, catchlight, placed marks with a live depth preview, styling, a voice per state), subject library, style and effect libraries, generation history.
- **AI Director**: an agent (below) that can use every feature above through MCP, with multi-question forms, a plan bar and image, video, audio, PDF and Word attachments.

## Install

Clone into `ComfyUI/custom_nodes/`, restart ComfyUI and open `http://127.0.0.1:8188/comfyreel/`:

```
cd ComfyUI/custom_nodes
git clone https://github.com/jtydhr88/ComfyReel
```

The built page is in `dist/`; after changing `src/`, rebuild with `npm install && npm run build`. The only Python dependency is `cryptography` for the phone camera's certificate (`pip install -r requirements.txt` if ComfyUI Manager did not install it).

Optional assets that are not in git:

```
node scripts/fetch-scene3d.mjs
node scripts/fetch-fonts.mjs
```

`fetch-scene3d.mjs` copies the 3D Director's rigged characters, animation clips and library props from a [ComfyTV](https://github.com/jtydhr88/ComfyTV) checkout next to ComfyReel (or a folder you pass). `fetch-fonts.mjs` downloads a curated set of open-license (OFL / Apache) Latin and CJK fonts for subtitles and text, with their licenses, into `assets/fonts/`.

Projects, their version history, 3D studios and agent chats are saved in a SQLite database, `user/__comfyreel/data.db`. Projects from older versions (JSON files under `comfyreel/projects/`, `comfyreel/versions/` and `comfyreel/studios/`) are imported automatically the first time you open ComfyReel; the files are left in place. The interface follows ComfyUI's language (English or Chinese).

## Workflows and models

Every canvas action runs one of the API workflows in `workflows/` or a graph built in `src/` through ComfyUI's `/prompt`. Models and tools whose files are missing are disabled with the missing file named. Folders are under `ComfyUI/models/`; the [Models](https://comfyreel.org/guides/models) page has the full list.

| Feature | Models / custom nodes |
|---|---|
| Image generation and most image tools | Qwen Image 2.1: `qwen_image_2.1_int8_convrot` (diffusion_models), `qwen3vl_8b_int8_convrot` (text_encoders), `qwen_image_2.1_vae_bf16` (vae) |
| Fast images | Z-Image Turbo: `z_image_turbo_bf16`, `qwen_3_4b`, `ae` |
| Angles | [`qwen-image-2.1-qma-camera-angles`](https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles) (loras) |
| Layers | `qwen_image_layered_bf16`, `qwen_image_layered_vae`, `qwen_2.5_vl_7b_fp8_scaled` |
| Upscale (image and video) | `4x-UltraSharp.pth` (upscale_models) |
| Remove background, matting, mockup | `birefnet.safetensors` (background_removal); mockup depth through [jtydhr88/comfyui_controlnet_aux](https://github.com/jtydhr88/comfyui_controlnet_aux) |
| Erase, move object | [comfyui-inpaint-nodes](https://github.com/Acly/comfyui-inpaint-nodes), `big-lama.pt` (inpaint); erase refines with Qwen Image 2.1 |
| Element edit, face pick, click / text selection, character avatar | `sam3.1_multiplex_fp16.safetensors` (checkpoints) |
| Video | MiniMax H3: `minimax_h3_fl2va_pruned_int8_convrot` (diffusion_models), `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16` (loras), `qwen3vl_32b_minimax_h3_nvfp4_awq` (text_encoders), `minimax_h3_video_vae_fp16`, `minimax_h3_audio_vae_fp32` (vae) |
| Reference video modes | `minimax_h3_ref2va_pruned_int8_convrot` (diffusion_models), `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16` (loras) |
| Motion capture | `minimax_h3_fun_controlnet_union_pruned_int8_convrot` (model_patches), comfyui_controlnet_aux, [ComfyUI-VideoHelperSuite](https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite) |
| Video edit, restyle, subject remove / modify / replace | Wan 2.2 Fun VACE 14B high and low noise, lightx2v 4-step LoRAs, `umt5_xxl_fp8_e4m3fn_scaled`, `wan_2.1_vae`, SAM 3, ComfyUI-VideoHelperSuite |
| Subtitle removal, agent object removal | LTX 2.3 (`ltx-2.3-22b-dev-fp8`, `gemma_3_12B_it_fp4_mixed`, IC-LoRAs), [jtydhr88/ComfyUI-LTXVideo](https://github.com/jtydhr88/ComfyUI-LTXVideo), [jtydhr88/ComfyUI-KJNodes](https://github.com/jtydhr88/ComfyUI-KJNodes) |
| Music / sound effects | `ace_step_v1_3.5b` / `stable-audio-open-1.0` + `t5-base` |
| Voice-over | [comfyui-kokoro](https://github.com/stavsap/comfyui-kokoro) |
| Voice cloning | [jtydhr88/ComfyUI-Easy-IndexTTS2](https://github.com/jtydhr88/ComfyUI-Easy-IndexTTS2) (IndexTTS 2, preferred: emotion and stability control) or [jtydhr88/ComfyUI_FL-CosyVoice3](https://github.com/jtydhr88/ComfyUI_FL-CosyVoice3) |
| Voice design | [jtydhr88/ComfyUI-VoxCPM](https://github.com/jtydhr88/ComfyUI-VoxCPM) with `VoxCPM2` (tts/VoxCPM) |
| Pitch | [comfyui-audio-pitch](https://github.com/Takenoko3333/comfyui-audio-pitch) |
| Voice effects | the bundled **ComfyReel Voice Effect** node (no model) |
| Vocal and background separation, speed | the bundled **ComfyReel Stem Separation** node with [`hdemucs_high_trained.pt`](https://download.pytorch.org/torchaudio/models/hdemucs_high_trained.pt) (audio_separation), and **ComfyReel Audio Speed** |
| Recording noise removal | the bundled **ComfyReel Speech Denoise** node with MossFormer2 SE 48K: [`last_best_checkpoint.pt`](https://huggingface.co/alibabasglab/MossFormer2_SE_48K/resolve/main/last_best_checkpoint.pt) saved as `MossFormer2_SE_48K.pt` (speech_enhance) |
| Sound-effect extraction | [ComfyUI-SAM-Audio](https://github.com/ethanfel/ComfyUI-SAM-Audio) |
| 3D Director body and motion capture | `sam_3d_body_dinov3_bf16` (detection), `rt_detr_v4-x-hgnet_fp32` (diffusion_models) |
| Panorama to 3D | `moge_2_vitl_normal_fp16` (geometry_estimation) |
| Voice input | `gemma4_e4b_it_fp8_scaled` (text_encoders) |
| Smart edit export, long video stitching | core nodes and the bundled **ComfyReel Timeline Render** node |

The Speech Denoise network in `nodes/vendor/mossformer2/` is ported from [ClearerVoice-Studio](https://github.com/modelscope/ClearerVoice-Studio) (Apache-2.0, see `nodes/vendor/mossformer2/LICENSE` and `nodes/vendor/mossformer2/NOTICE`) and runs on torch alone. The Hybrid Demucs separation and the phase vocoder in `nodes/vendor/torchaudio_ports/` are ported from [torchaudio](https://github.com/pytorch/audio) (MIT and BSD-2-Clause, see `nodes/vendor/torchaudio_ports/LICENSE` and `nodes/vendor/torchaudio_ports/NOTICE`) and run on torch alone too.

Every recommended node pack installs with ComfyUI Manager without changing any package ComfyUI installs; `node scripts/check-node-deps.mjs --clean <venv folder> <python>` checks this in a fresh environment and flags pins and upper bounds on ComfyUI's packages, mixed cv2 or onnxruntime distributions, and pip installs at run time. Install the jtydhr88 forks linked above instead of the originals, which change ComfyUI's packages: comfyui_controlnet_aux pulls a second cv2 distribution through mediapipe and pip installs mediapipe and the latest protobuf at run time, ComfyUI-KJNodes installs opencv-python-headless over the opencv-python the other packs use, and ComfyUI-LTXVideo, ComfyUI-VoxCPM and ComfyUI_FL-CosyVoice3 install diffusers, which downgrades huggingface-hub from 2.x to 1.x (LTXVideo and VoxCPM never import it; the CosyVoice fork needs it only for CosyVoice2 and CosyVoice-300M, so install diffusers yourself for those). The [IndexTTS 2 fork](https://github.com/jtydhr88/ComfyUI-Easy-IndexTTS2) runs on transformers 5 and drops `descript-audiotools`, which the original installs and which downgrades protobuf to 3.19. comfyui_controlnet_aux still installs onnxruntime-gpu next to the onnxruntime that Kokoro and CosyVoice 3 need; ComfyUI itself does not use onnxruntime.

Text nodes, scripts, prompt optimization and shot breakdowns are single calls to the default agent (`POST /comfyreel/bot/complete`), so they need the agent turned on.

## AI Director

Open **AI Director** in the bottom toolbar, then AI Director settings: turn on MCP and the agent. It is off by default. Pick the agent per chat:

| Agent | What it needs |
|---|---|
| Claude Code | `claude` on PATH, logged in |
| Codex | `codex` on PATH, logged in |
| Qwen Code | `qwen` on PATH with a model configured |
| DeepSeek Harness | `dsh` on PATH, signed in |
| Local LLM | any OpenAI-compatible endpoint with tool calling (Local LLM URL); set `COMFYREEL_LOCAL_LLM_API_KEY` before starting ComfyUI if it needs a key |

ComfyReel never stores credentials. The agent works on the open canvas through ComfyReel's MCP server at `POST /comfyreel/mcp?project=<id>`, which any local MCP client can also use: read the canvas, add and link nodes, generate, apply image and video tools, write scripts and screenplays, edit smart edit timelines, analyze videos, build 3D Director scenes, use the subject library and a per-project workspace. Canvas tools are executed by the open ComfyReel tab of the project, so keep it open while the agent works. Chats are stored in `user/__comfyreel/data.db`; built-in skills are in `skills/`, your own in `user/<user>/comfyreel/skills/`.

## Phone virtual camera

In a 3D Director, select a camera and open Motion: scan the code with a phone on the same Wi-Fi. The phone talks only to your ComfyUI; the live view streams to it over WebRTC on the LAN, with no STUN, relay or cloud service. Opening Motion starts an HTTPS listener on the LAN at ComfyUI's port + 1 that serves only the phone page and its socket, with a self-signed certificate kept in the ComfyReel system user folder; allow that port in the firewall.

If that port cannot be opened, the phone falls back to ComfyUI's own address:

- Phones can only reach ComfyUI when it listens on the network: start it with `--listen 0.0.0.0` (plus `--port` if needed) and allow that port in the firewall.
- Phone browsers only expose the gyroscope over HTTPS. Add `--tls-keyfile key.pem --tls-certfile cert.pem` (a self-signed certificate works; accept the warning on the phone). Over plain HTTP the phone still steers the camera with its joysticks.

## Development

`npm run dev` starts Vite with `/api`, `/ws` and the ComfyReel routes proxied to `http://127.0.0.1:8188` (override with `COMFY_URL`). `npm run typecheck` runs TypeScript. `npm run check` runs typecheck, oxlint, vitest, the locale check, knip, dependency-cruiser, ruff and pytest (set `PYTHON` to the ComfyUI python); `npm run check:dist` verifies `dist/` matches a fresh build. Opt-in pre-commit hook: `git config core.hooksPath .githooks`.

`src/` is split by domain: `platform/` (ComfyUI client in `platform/comfy/`, i18n, ids, LLM, media helpers), `ui/` (shared primitives only), `canvas/`, `nodes/`, `generation/`, `tools/{image,video}/`, `audio/`, `script/`, `storyboard/`, `timeline/`, `opening/`, `director3d/`, `studio3d/`, `charstudio/`, `agent/`, `skills/`, `library/`, `home/`, `three/`, `fonts/`. Logic modules sit at the domain root and components in its `ui/` folder (`timeline/`, `director3d/`, `studio3d/`, `nodes/` and `home/` keep a flat layout); strings and styles live in the matching `src/locales/<domain>/` and `src/styles/<domain>.css`. `npm run deps` enforces the layers: `platform/` imports only `platform/`, `src/ui/` imports only `ui/` and `platform/`, and `.ts` logic never imports a domain `ui/` folder or a component file.

The ComfyUI nodes are in `nodes/`: each module ends with its own `NODE_CLASS_MAPPINGS` and `NODE_DISPLAY_NAME_MAPPINGS`, and `nodes/__init__.py` collects every module in the package, so a new node is a new file there. Ported model code is in `nodes/vendor/`.

```
python -m pytest tests -c pyproject.toml
```

The documentation site is in `docs-site/` (Mintlify); see its README.

## License

MIT
