import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { hasAudio } from './matting/graph'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import type { Box } from './videoOps'
import { snap } from '../../platform/snap'
import { fillPrompt, toolPrompt } from '../../generation/toolPrompts'

export const VACE = 'subject-vace'

export const VACE_MODELS: PromptGraph = {
  s1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
  w1: { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors', weight_dtype: 'default' } },
  w2: { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors', weight_dtype: 'default' } },
  w3: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['w1', 0], lora_name: 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors', strength_model: 1 } },
  w4: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['w2', 0], lora_name: 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors', strength_model: 1 } },
  w5: { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
  w6: { class_type: 'VAELoader', inputs: { vae_name: 'wan_2.1_vae.safetensors' } },
}

const NEGATIVE = '色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走'
const REPLACE = 'The subject from the reference image, matching the original pose, motion, lighting and perspective.'
const AREA = 832 * 480
const BUDGET = AREA * 121
const GUESS_FPS = 30
const GROW = 12
const FEATHER = 9
const GREY = 0x808080
/** Detection threshold for a part found by name, lower than for a click: a named part scores lower than the object clicked. */
export const NOUN_THRESHOLD = 0.3

const seed = () => Math.floor(Math.random() * 2 ** 31)

export type SubjectMark = Extract<Op, { type: 'subjectEdit' }>['marks'][number]
/** A mark with what it becomes: `noun` names the part, `look` its new look in English. */
export interface ToldMark { points: [number, number][]; box?: Box; text: string; noun?: string; look?: string }
type Ref = [string, number]

const ROWS = ['top', 'middle', 'bottom']
const COLS = ['left', 'center', 'right']

function where(m: Pick<ToldMark, 'points' | 'box'>): string {
  const [cx, cy] = m.box ? [m.box[0] + m.box[2] / 2, m.box[1] + m.box[3] / 2] : m.points.length ? m.points[0] : [0.5, 0.5]
  const [row, col] = [ROWS[Math.min(2, Math.floor(cy * 3))], COLS[Math.min(2, Math.floor(cx * 3))]]
  return row === 'middle' && col === 'center' ? 'the center' : `the ${row} ${col}`
}

/**
 * What Wan VACE is told for a modified part: {0} is what each part becomes, in English when an agent read the instruction, else the
 * instruction itself; {1} the part. The result alone, not the instruction: "把灰色西装外套改成红色皮夹克" next to its English look left
 * grey panels in the red jacket in 1 of 2 seeds on Spark2, the look alone gave an all-red jacket in 3 of 3 and kept the bag strap over it.
 */
export const MODIFY_PROMPT = '{0}\nThe {1} keeps its shape, folds and movement; anything lying over it, such as a strap or a hand, stays as it is.'

/** What one mark's part or area becomes. */
function result(m: ToldMark): string {
  if (!m.look) return m.text
  return m.noun ? `The ${m.noun} is now ${m.look}, the same colour all over it.` : m.look
}

/** One line per mark, each tied to its place in the frame when there are several. */
export function modifyPrompt(marks: ToldMark[]): string {
  const told = marks.filter((m) => m.text)
  const said = told.length === 1 ? result(told[0]) : told.map((m) => `At ${where(m)}: ${result(m)}`).join('\n')
  const nouns = [...new Set(told.map((m) => m.noun).filter(Boolean))]
  return fillPrompt(toolPrompt('subjectModify', MODIFY_PROMPT), { 0: said, 1: nouns.length ? nouns.join(' and ') : 'subject' })
}

function promptOf(op: Extract<Op, { type: 'subjectEdit' }>): string {
  const told = op.marks.filter((m) => m.text)
  if (!told.length) return REPLACE
  if (op.marks.length === 1) return told[0].text
  return told.map((m) => `the subject at ${where(m)}: ${m.text}`).join('; ')
}

function trackedMask(g: PromptGraph, marks: SubjectMark[], w: number, h: number, frames: Ref): Ref {
  Object.assign(g, {
    s2: { class_type: 'ImageFromBatch', inputs: { image: frames, batch_index: 0, length: 1 } },
    s4: { class_type: 'SAM3_VideoTrack', inputs: { images: frames, model: ['s1', 0], detection_threshold: 0.4, max_objects: marks.length, detect_interval: 1, initial_mask: ['sm', 0] } },
    s5: { class_type: 'SAM3_TrackToMask', inputs: { track_data: ['s4', 0], object_indices: '' } },
    sm: { class_type: 'BatchMasksNode', inputs: Object.fromEntries(marks.map((m, i) => [`masks.mask${i}`, detect(g, m, i, w, h)])) },
  })
  return ['s5', 0]
}

function paintedMask(g: PromptGraph, marks: SubjectMark[], w: number, h: number, count: Ref | number): Ref {
  marks.forEach((m, i) => Object.assign(g, {
    [`b${i}a`]: { class_type: 'LoadImageMask', inputs: { image: annotated(m.mask!), channel: 'red' } },
    [`b${i}b`]: { class_type: 'MaskToImage', inputs: { mask: [`b${i}a`, 0] } },
    [`b${i}c`]: { class_type: 'ImageScale', inputs: { image: [`b${i}b`, 0], upscale_method: 'bilinear', width: w, height: h, crop: 'disabled' } },
    [`b${i}d`]: { class_type: 'ImageToMask', inputs: { image: [`b${i}c`, 0], channel: 'red' } },
    ...(i ? { [`bu${i}`]: { class_type: 'MaskComposite', inputs: { destination: [i > 1 ? `bu${i - 1}` : 'b0d', 0], source: [`b${i}d`, 0], x: 0, y: 0, operation: 'add' } } } : {}),
  }))
  Object.assign(g, {
    bv: { class_type: 'MaskToImage', inputs: { mask: [marks.length > 1 ? `bu${marks.length - 1}` : 'b0d', 0] } },
    bw: { class_type: 'RepeatImageBatch', inputs: { image: ['bv', 0], amount: count } },
    bx: { class_type: 'ImageToMask', inputs: { image: ['bw', 0], channel: 'red' } },
  })
  return ['bx', 0]
}

const pixelBox = ([x, y, bw, bh]: Box, w: number, h: number) => ({ x: Math.round(x * w), y: Math.round(y * h), width: Math.max(1, Math.round(bw * w)), height: Math.max(1, Math.round(bh * h)) })

/** The first-frame mask of a mark: the object in its box, or the one clicked. */
function detect(g: PromptGraph, m: SubjectMark, i: number, w: number, h: number): [string, number] {
  g[`d${i}`] = { class_type: 'SAM3_Detect', inputs: { model: ['s1', 0], image: ['s2', 0], threshold: 0.4, refine_iterations: 2, individual_masks: false } }
  if (m.box) {
    g[`d${i}b`] = { class_type: 'PrimitiveBoundingBox', inputs: pixelBox(m.box, w, h) }
    g[`d${i}`].inputs.bboxes = [`d${i}b`, 0]
  } else g[`d${i}`].inputs.positive_coords = JSON.stringify(m.points.map(([x, y]) => ({ x: Math.round(x * w), y: Math.round(y * h) })))
  return [`d${i}`, 0]
}

export async function vaceGraph(video: string, text: string, images: string[], prefix: string): Promise<{ g: PromptGraph; w: number; h: number }> {
  const [vw, vh, length] = await videoDims(video)
  const area = Math.min(AREA, BUDGET / Math.max(1, length * GUESS_FPS))
  const [w, h] = [snap(Math.sqrt(area * vw / vh), 16, 256), snap(Math.sqrt(area * vh / vw), 16, 256)]
  const g: PromptGraph = {
    ...structuredClone(VACE_MODELS),
    v1: { class_type: 'VHS_LoadVideo', inputs: { video: annotated(video), force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1 } },
    v2: { class_type: 'VHS_VideoInfoLoaded', inputs: { video_info: ['v1', 3] } },
    v3: { class_type: 'ImageScale', inputs: { image: ['v1', 0], upscale_method: 'area', width: w, height: h, crop: 'disabled' } },
    w7: { class_type: 'ModelSamplingSD3', inputs: { model: ['w3', 0], shift: 8 } },
    w8: { class_type: 'ModelSamplingSD3', inputs: { model: ['w4', 0], shift: 8 } },
    c1: { class_type: 'CLIPTextEncode', inputs: { clip: ['w5', 0], text } },
    c2: { class_type: 'CLIPTextEncode', inputs: { clip: ['w5', 0], text: NEGATIVE } },
    c3: { class_type: 'ComfyMathExpression', inputs: { expression: 'a + (4 - (a - 1) % 4) % 4', 'values.a': ['v1', 1] } },
    c4: { class_type: 'WanVaceToVideo', inputs: { positive: ['c1', 0], negative: ['c2', 0], vae: ['w6', 0], width: w, height: h, length: ['c3', 1], batch_size: 1, strength: 1 } },
    x1: {
      class_type: 'KSamplerAdvanced',
      inputs: {
        model: ['w7', 0], add_noise: 'enable', noise_seed: seed(), steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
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
    x5: { class_type: 'ImageFromBatch', inputs: { image: ['x4', 0], batch_index: 0, length: ['v1', 1] } },
    x6: { class_type: 'ImageScale', inputs: { image: ['x5', 0], upscale_method: 'lanczos', width: vw, height: vh, crop: 'disabled' } },
    o2: {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['x6', 0], frame_rate: ['v2', 0], loop_count: 0, filename_prefix: prefix, format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 19,
        save_metadata: true, trim_to_audio: false, pingpong: false, save_output: true,
      },
    },
  }
  images.forEach((image, i) => {
    g[`r${i}`] = { class_type: 'LoadImage', inputs: { image: annotated(image) } }
    if (i) g[`rs${i}`] = {
      class_type: 'ImageStitch',
      inputs: {
        image1: [i > 1 ? `rs${i - 1}` : 'r0', 0],
        image2: [`r${i}`, 0],
        direction: 'right',
        match_image_size: true,
        spacing_width: 0,
        spacing_color: 'white',
      },
    }
  })
  if (images.length) {
    g.rp = {
      class_type: 'ResizeAndPadImage',
      inputs: {
        image: [images.length > 1 ? `rs${images.length - 1}` : 'r0', 0],
        target_width: w,
        target_height: h,
        padding_color: 'white',
        interpolation: 'lanczos',
      },
    }
    g.c4.inputs.reference_image = ['rp', 0]
  }
  if (await hasAudio(video)) g.o2.inputs.audio = ['v1', 2]
  return { g, w, h }
}

export function subjectMask(g: PromptGraph, marks: SubjectMark[], w: number, h: number, frames: Ref, count: Ref | number): Ref {
  const tracked = marks.filter((m) => !m.mask)
  const painted = marks.filter((m) => m.mask)
  const masks = [...(tracked.length ? [trackedMask(g, tracked, w, h, frames)] : []), ...(painted.length ? [paintedMask(g, painted, w, h, count)] : [])]
  if (masks.length > 1) g.ku = { class_type: 'MaskComposite', inputs: { destination: masks[0], source: masks[1], x: 0, y: 0, operation: 'add' } }
  g.k1 = { class_type: 'GrowMask', inputs: { mask: masks.length > 1 ? ['ku', 0] : masks[0], expand: GROW, tapered_corners: true } }
  return ['k1', 0]
}

export async function subjectGraph(video: string, op: Extract<Op, { type: 'subjectEdit' }>): Promise<Built> {
  const { g, w, h } = await vaceGraph(video, promptOf(op), op.marks.flatMap((m) => (m.image ? [m.image] : [])), 'comfyreel/subject')
  subjectMask(g, op.marks, w, h, ['v3', 0], ['v1', 1])
  Object.assign(g, {
    k2: { class_type: 'EmptyImage', inputs: { width: w, height: h, batch_size: 1, color: GREY } },
    k3: { class_type: 'ImageCompositeMasked', inputs: { destination: ['v3', 0], source: ['k2', 0], x: 0, y: 0, resize_source: false, mask: ['k1', 0] } },
    m1: { class_type: 'MaskToImage', inputs: { mask: ['k1', 0] } },
    m2: { class_type: 'ImageBlur', inputs: { image: ['m1', 0], blur_radius: FEATHER, sigma: FEATHER / 2 } },
    m3: { class_type: 'ImageToMask', inputs: { image: ['m2', 0], channel: 'red' } },
    o1: { class_type: 'ImageCompositeMasked', inputs: { destination: ['v1', 0], source: ['x6', 0], x: 0, y: 0, resize_source: false, mask: ['m3', 0] } },
  })
  Object.assign(g.c4.inputs, { control_video: ['k3', 0], control_masks: ['k1', 0] })
  g.o2.inputs.images = ['o1', 0]
  return { graph: g, result: 'o2' }
}
