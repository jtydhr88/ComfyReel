import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { videoDims } from '../../platform/media'
import { mediaInfo } from '../../platform/mediaInfo'
import { videoSize } from '../../generation/size'
import { seed } from '../../generation/workflows'
import type { Link } from '../../generation/customNeeds'
import { h3Grid } from './clipEdit/h3'

/** H3 runs at 24 frames a second; source frames are read at that rate. */
export const RATE = 24
/** Frames from the source that anchor each end of a reshot segment, so it joins the source in motion and not only in one picture. */
export const GUIDE = 5
/** Frames of the source an extension starts from (one H3 clip length). */
const LEAD = 22

const MODELS = {
  ref: ['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors', 4],
  fl: ['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors', 6],
} as const

const FULL_STEPS = 20

/** The shared loaders of a guided H3 graph; `kind` picks the reference model (sees a whole clip) or the first/last frame model, `turbo` its few-step LoRA. */
function loaders(g: PromptGraph, kind: keyof typeof MODELS, turbo = true) {
  const [unet, lora] = MODELS[kind]
  if (turbo) g.gm2 = { class_type: 'LoraLoaderModelOnly', inputs: { model: ['gm1', 0], lora_name: lora, strength_model: 1 } }
  Object.assign(g, {
    gm1: { class_type: 'UNETLoader', inputs: { unet_name: unet, weight_dtype: 'default' } },
    gm3: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', type: 'minimax', device: 'default' } },
    gm4: { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_video_vae_fp16.safetensors' } },
    gm5: { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_audio_vae_fp32.safetensors' } },
  })
}

/** Frames `from`..`from + count` of the video at 24 fps, scaled to the generation size, with their sound. */
function source(g: PromptGraph, key: string, video: string, from: number, count: number, w: number, h: number): { frames: Link; audio: Link } {
  g[key] = {
    class_type: 'VHS_LoadVideo',
    inputs: { video: annotated(video), force_rate: RATE, custom_width: 0, custom_height: 0, frame_load_cap: count, skip_first_frames: Math.max(0, from), select_every_nth: 1 },
  }
  g[`${key}s`] = { class_type: 'ImageScale', inputs: { image: [key, 0], upscale_method: 'area', width: w, height: h, crop: 'disabled' } }
  return { frames: [`${key}s`, 0], audio: [key, 2] }
}

function guide(g: PromptGraph, key: string, positive: Link, latent: Link, image: Link, at: number, audio?: Link): Link {
  g[key] = { class_type: 'MiniMaxH3AddGuide', inputs: { positive, latent, frame_idx: at, vae: ['gm4', 0], audio_vae: ['gm5', 0], image, ...(audio ? { audio } : {}) } }
  return [key, 0]
}

function frames(g: PromptGraph, key: string, image: Link, from: number, count: number): Link {
  g[key] = { class_type: 'ImageFromBatch', inputs: { image, batch_index: from, length: count } }
  return [key, 0]
}

/** Samples, decodes and keeps `keep` frames from `from` as a clip with its own sound (the clip is the result's VIDEO link). */
function finish(g: PromptGraph, positive: Link, latent: Link, from: number, keep: number): Link {
  const model = g.gm2 ? 'gm2' : 'gm1'
  const steps = !g.gm2 ? FULL_STEPS : g.gm1.inputs.unet_name === MODELS.ref[0] ? MODELS.ref[2] : MODELS.fl[2]
  Object.assign(g, {
    gx1: { class_type: 'RandomNoise', inputs: { noise_seed: seed() } },
    gx2: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'res_multistep' } },
    gx3: { class_type: 'BasicGuider', inputs: { model: [model, 0], conditioning: positive } },
    gx4: { class_type: 'BasicScheduler', inputs: { model: [model, 0], scheduler: 'simple', steps, denoise: 1 } },
    gx5: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['gx1', 0], guider: ['gx3', 0], sampler: ['gx2', 0], sigmas: ['gx4', 0], latent_image: latent } },
    gd1: { class_type: 'VAEDecode', inputs: { samples: ['gx5', 0], vae: ['gm4', 0] } },
    gd2: { class_type: 'VAEDecodeAudio', inputs: { samples: ['gx5', 0], vae: ['gm5', 0] } },
    gd3: { class_type: 'ImageFromBatch', inputs: { image: ['gd1', 0], batch_index: from, length: keep } },
    gd4: { class_type: 'TrimAudioDuration', inputs: { audio: ['gd2', 0], start_index: from / RATE, duration: keep / RATE } },
    gd5: { class_type: 'CreateVideo', inputs: { images: ['gd3', 0], fps: RATE, audio: ['gd4', 0] } },
    gd6: { class_type: 'SaveVideo', inputs: { video: ['gd5', 0], filename_prefix: 'comfyreel/video', format: 'auto', codec: 'auto' } },
  })
  return ['gd5', 0]
}

export interface Guided { graph: PromptGraph; result: string; video: Link }

/**
 * A new take of `start`..`end` of the video that joins it in motion: its first and last five frames are the source's own, anchored as guide
 * clips. `keep` (keep the shot) also shows the reference model the whole segment, so people, background and timing follow the source
 * while the action follows the instruction; without it the first/last frame model shoots the segment freely between the two anchors.
 */
export async function reshootClip(video: string, start: number, end: number, prompt: string, keep: boolean): Promise<Guided> {
  const [vw, vh] = await videoDims(video)
  const sound = (await mediaInfo(video)).audio
  const [w, h] = videoSize(vw / vh)
  const n = Math.max(2 * GUIDE, Math.round((end - start) * RATE))
  const g: PromptGraph = {}
  loaders(g, keep ? 'ref' : 'fl')
  const seg = source(g, 'gs', video, Math.round(start * RATE), n, w, h)
  g.gc = keep
    ? {
      class_type: 'MiniMaxH3ReferenceToVideo',
      inputs: {
        clip: ['gm3', 0], prompt, width: w, height: h, length: h3Grid(n), ref_image_size: 'match', vae: ['gm4', 0], audio_vae: ['gm5', 0],
        'ref_videos.ref_video_0': seg.frames, ...(sound ? { 'ref_video_audios.ref_video_audio_0': seg.audio } : {}),
      },
    }
    : { class_type: 'MiniMaxH3ImageToVideo', inputs: { clip: ['gm3', 0], vae: ['gm4', 0], prompt, width: w, height: h, length: h3Grid(n) } }
  const head = guide(g, 'gg1', ['gc', 0], ['gc', 1], frames(g, 'gf1', seg.frames, 0, GUIDE), 0)
  const both = guide(g, 'gg2', head, ['gc', 1], frames(g, 'gf2', seg.frames, n - GUIDE, GUIDE), n - GUIDE)
  return { graph: g, result: 'gd6', video: finish(g, both, ['gc', 1], 0, n) }
}

/** An extension that starts from the last 22 frames of the video before `until` (its end when absent), anchored with their sound at frame 0. */
export async function extendClip(video: string, until: number, seconds: number, prompt: string): Promise<Guided> {
  const [vw, vh, length] = await videoDims(video)
  const sound = (await mediaInfo(video)).audio
  const [w, h] = videoSize(vw / vh)
  const end = Math.round((until || length) * RATE)
  const lead = Math.min(LEAD, end)
  const n = Math.round(seconds * RATE)
  const g: PromptGraph = {}
  // the full model, as the extension ran before: it makes a new part of the film, not a quick take
  loaders(g, 'fl', false)
  const tail = source(g, 'gs', video, end - lead, lead, w, h)
  g.gc = { class_type: 'MiniMaxH3ImageToVideo', inputs: { clip: ['gm3', 0], vae: ['gm4', 0], prompt, width: w, height: h, length: h3Grid(lead + n) } }
  const lead2 = guide(g, 'gg1', ['gc', 0], ['gc', 1], tail.frames, 0, sound ? tail.audio : undefined)
  return { graph: g, result: 'gd6', video: finish(g, lead2, ['gc', 1], lead, n) }
}
