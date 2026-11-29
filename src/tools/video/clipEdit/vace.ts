import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { VACE_MODELS } from '../subjectVace'
import { blank, maskAt, scaled, sourceWindow, spliced, stepFrames, toImage, toMask, maskWindow, pasted, type Over, type Ref, type Window } from './pieces'
import type { ClipPlan } from './plan'

const NEGATIVE = '色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，' +
  '画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走'
/** The research settings: shift 8, the area under the mask grey, the mask grown 12 px and pasted back over a 9 px fade. */
const SHIFT = 8
const GREY = 0x808080
const VACE_GROW = 12
const VACE_FEATHER = 9

/** Wan VACE frame counts are 4k + 1. */
export const vaceGrid = (n: number) => Math.max(5, n + ((4 - ((n - 1) % 4)) % 4))

/**
 * One window on Wan 2.2 Fun VACE: the edited reference frame and the guide frames of the window before are laid into the control video
 * with mask 0 (kept as they are), the rest of the masked area is grey with mask 1, so VACE carries the edit from the kept frames through
 * the clip. The result goes back onto the source through the faded mask.
 */
export function vaceWindow(plan: ClipPlan, win: Window, prompt: string, mask: string, done: string[][], seed: number): { g: PromptGraph; frames: Ref } {
  const [w, h] = plan.work
  const g: PromptGraph = structuredClone(VACE_MODELS)
  delete g.s1
  const source = scaled(g, 'vs', sourceWindow(g, plan.video, win), w, h)
  const hard = maskAt(g, 'ks', maskWindow(g, mask, win), w, h)
  g.kg = { class_type: 'GrowMask', inputs: { mask: hard, expand: Math.round(VACE_GROW * (w / plan.size[0])), tapered_corners: true } }
  blank(g, 'gy', w, h, 1, GREY)
  g.gc = { class_type: 'ImageCompositeMasked', inputs: { destination: source, source: ['gy', 0], x: 0, y: 0, resize_source: false, mask: ['kg', 0] } }
  const overs: Over[] = []
  if (win.edited !== undefined) {
    g.e1 = { class_type: 'LoadImage', inputs: { image: annotated(plan.edited) } }
    overs.push({ at: win.edited, frames: scaled(g, 'e2', ['e1', 0], w, h), count: 1 })
  }
  if (win.guide) {
    const { step, side, count } = win.guide
    const from = side === 'start' ? plan.windows[step].n - count : 0
    overs.push({ at: side === 'start' ? 0 : win.n - count, frames: stepFrames(g, 'gd', done[step][0], from, count, w, h), count })
  }
  const control = spliced(g, 'cv', ['gc', 0], win.grid, overs)
  const keep = overs.map((o, i) => ({ ...o, frames: blank(g, `kk${i}`, w, h, o.count) }))
  const masks = toMask(g, 'cm', spliced(g, 'cmi', toImage(g, 'cmb', ['kg', 0]), win.grid, keep))
  Object.assign(g, {
    w7: { class_type: 'ModelSamplingSD3', inputs: { model: ['w3', 0], shift: SHIFT } },
    w8: { class_type: 'ModelSamplingSD3', inputs: { model: ['w4', 0], shift: SHIFT } },
    c1: { class_type: 'CLIPTextEncode', inputs: { clip: ['w5', 0], text: prompt } },
    c2: { class_type: 'CLIPTextEncode', inputs: { clip: ['w5', 0], text: NEGATIVE } },
    c4: {
      class_type: 'WanVaceToVideo',
      inputs: { positive: ['c1', 0], negative: ['c2', 0], vae: ['w6', 0], width: w, height: h, length: win.grid, batch_size: 1, strength: 1, control_video: control, control_masks: masks },
    },
    x1: {
      class_type: 'KSamplerAdvanced',
      inputs: {
        model: ['w7', 0], add_noise: 'enable', noise_seed: seed, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
        positive: ['c4', 0], negative: ['c4', 1], latent_image: ['c4', 2], start_at_step: 0, end_at_step: 2, return_with_leftover_noise: 'enable',
      },
    },
    x2: {
      class_type: 'KSamplerAdvanced',
      inputs: {
        model: ['w8', 0], add_noise: 'disable', noise_seed: 0, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
        positive: ['c4', 0], negative: ['c4', 1], latent_image: ['x1', 0], start_at_step: 2, end_at_step: 10000, return_with_leftover_noise: 'disable',
      },
    },
    x3: { class_type: 'TrimVideoLatent', inputs: { samples: ['x2', 0], trim_amount: ['c4', 3] } },
    x4: { class_type: 'VAEDecode', inputs: { samples: ['x3', 0], vae: ['w6', 0] } },
  })
  return { g, frames: pasted(g, ['x4', 0], win, plan.size, ['k6', 0], VACE_GROW, VACE_FEATHER) }
}
