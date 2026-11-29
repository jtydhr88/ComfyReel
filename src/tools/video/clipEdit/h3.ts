import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { blank, maskAt, scaled, sourceWindow, spliced, stepFrames, toImage, toMask, maskWindow, pasted, type Over, type Ref, type Window } from './pieces'
import type { ClipPlan } from './plan'

const REF_MODEL = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'
const STEPS = 20
/** A part is grown 24 px before H3 redraws it: at 10 px a thin rim of the old jacket stayed at its edge on Spark2. */
const H3_GROW = 24
const H3_FEATHER = 9

/** H3 clip lengths are 17k + 5 frames. */
export const h3Grid = (n: number) => Math.max(5, n) + ((5 - (Math.max(5, n) % 17)) + 17) % 17

function models(g: PromptGraph) {
  Object.assign(g, {
    h1: { class_type: 'UNETLoader', inputs: { unet_name: REF_MODEL, weight_dtype: 'default' } },
    h3: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', type: 'minimax', device: 'default' } },
    h4: { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_video_vae_fp16.safetensors' } },
    h5: { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_audio_vae_fp32.safetensors' } },
  })
}

/** The window's sound for the audio half of the latent, kept as it is (mask 0): the source's, padded with silence to the grid. */
function sound(g: PromptGraph, plan: ClipPlan, win: Window): Ref {
  const pad = (win.grid - (plan.audio ? win.n : 0)) / plan.fps
  g.a0 = { class_type: 'EmptyAudio', inputs: { duration: pad, sample_rate: 44100, channels: 2 } }
  if (plan.audio) {
    g.a1 = { class_type: 'TrimAudioDuration', inputs: { audio: ['v2', 1], start_index: win.from / plan.fps, duration: win.n / plan.fps } }
    g.a2 = { class_type: 'AudioConcat', inputs: { audio1: ['a1', 0], audio2: ['a0', 0], direction: 'after' } }
  }
  g.a3 = { class_type: 'VAEEncodeAudio', inputs: { audio: [plan.audio ? 'a2' : 'a0', 0], vae: ['h5', 0] } }
  g.a4 = { class_type: 'SolidMask', inputs: { value: 0, width: 32, height: 32 } }
  g.a5 = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['a3', 0], mask: ['a4', 0] } }
  return ['a5', 0]
}

/**
 * One window on MiniMax H3 (the reference model, no turbo LoRA): the source is encoded and only the masked area is sampled again
 * (a latent noise mask), with the edited reference frame as <Picture 1>; guide frames of the window before are kept as they are.
 * Without a mask (a whole-clip edit) the whole picture is sampled again, with the source as <Video 1> so people and motion stay.
 */
export function h3Window(plan: ClipPlan, win: Window, prompt: string, mask: string | null, done: string[][], seed: number): { g: PromptGraph; frames: Ref } {
  const [w, h] = plan.work
  const whole = plan.mode === 'whole'
  const g: PromptGraph = {}
  models(g)
  const frames = scaled(g, 'vs', sourceWindow(g, plan.video, win), w, h)
  const overs: Over[] = []
  if (win.guide) {
    const { step, side, count } = win.guide
    const from = side === 'start' ? plan.windows[step].n - count : 0
    overs.push({ at: side === 'start' ? 0 : win.n - count, frames: stepFrames(g, 'gd', done[step][0], from, count, w, h), count })
  }
  const hard = mask ? maskAt(g, 'ks', maskWindow(g, mask, win), w, h) : null
  g.r1 = { class_type: 'LoadImage', inputs: { image: annotated(plan.edited) } }
  g.c1 = {
    class_type: 'MiniMaxH3ReferenceToVideo',
    inputs: {
      clip: ['h3', 0], prompt, width: w, height: h, length: win.grid, ref_image_size: 'match', vae: ['h4', 0], audio_vae: ['h5', 0], 'ref_images.ref_image_0': ['r1', 0],
      ...(whole ? { 'ref_videos.ref_video_0': frames } : {}),
    },
  }
  const latent = whole && !overs.length ? (['c1', 1] as Ref) : encoded(g, plan, win, frames, overs, whole ? null : hard)
  if (whole) wholeSampler(g, latent, seed)
  else {
    g.x1 = {
      class_type: 'KSampler',
      inputs: { model: ['h1', 0], seed, steps: STEPS, cfg: 1, sampler_name: 'euler_ancestral', scheduler: 'simple', positive: ['c1', 0], negative: ['c1', 0], latent_image: latent, denoise: 1 },
    }
  }
  g.x2 = { class_type: 'VAEDecode', inputs: { samples: ['x1', 0], vae: ['h4', 0] } }
  const [grow, feather] = whole ? [WHOLE_GROW, H3_FEATHER] : [H3_GROW, H3_FEATHER]
  return { g, frames: pasted(g, ['x2', 0], win, plan.size, hard ? ['k6', 0] : null, grow, feather) }
}

/** A whole-clip edit pasted back through the area the edit changed keeps a narrow margin around it. */
const WHOLE_GROW = 4

/** The window encoded with its guide frames laid in, sampled again only where `area` is white (everywhere without one) and not on the guides. */
function encoded(g: PromptGraph, plan: ClipPlan, win: Window, frames: Ref, overs: Over[], hard: Ref | null): Ref {
  const [w, h] = plan.work
  const pixels = spliced(g, 'px', frames, win.grid, overs)
  let area: Ref
  if (hard) {
    g.kg = { class_type: 'GrowMask', inputs: { mask: hard, expand: Math.round(H3_GROW * (w / plan.size[0])), tapered_corners: true } }
    area = toImage(g, 'km', ['kg', 0])
  } else area = blank(g, 'km', w, h, win.grid, 0xffffff)
  const keep = overs.map((o, i) => ({ ...o, frames: blank(g, `kk${i}`, w, h, o.count) }))
  const noise = toMask(g, 'kn', spliced(g, 'kni', area, win.grid, keep))
  g.e1 = { class_type: 'VAEEncode', inputs: { pixels, vae: ['h4', 0] } }
  g.e2 = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['e1', 0], mask: noise } }
  g.e3 = { class_type: 'LTXVConcatAVLatent', inputs: { video_latent: ['e2', 0], audio_latent: sound(g, plan, win) } }
  return ['e3', 0]
}

/** The whole-clip route as tested: res_multistep on the reference model's own latent, 20 steps. */
function wholeSampler(g: PromptGraph, latent: Ref, seed: number) {
  Object.assign(g, {
    x1a: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    x1b: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'res_multistep' } },
    x1c: { class_type: 'BasicGuider', inputs: { model: ['h1', 0], conditioning: ['c1', 0] } },
    x1d: { class_type: 'BasicScheduler', inputs: { model: ['h1', 0], scheduler: 'simple', steps: STEPS, denoise: 1 } },
    x1: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['x1a', 0], guider: ['x1c', 0], sampler: ['x1b', 0], sigmas: ['x1d', 0], latent_image: latent } },
  })
}
