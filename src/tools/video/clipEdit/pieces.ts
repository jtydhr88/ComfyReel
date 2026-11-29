import { annotated, type PromptGraph } from '../../../platform/comfy/api'

export type Ref = [string, number]

/** The last frame of a batch: ImageFromBatch clamps the index to the batch. */
const LAST = 4095

/** What one model run covers: `n` source frames from `from`, padded to `grid` frames for the model. */
export interface Window {
  from: number
  n: number
  grid: number
  /** Frames of a neighbouring window's result laid over this one's first (`start`) or last (`end`) frames and kept as they are. */
  guide?: { step: number; side: 'start' | 'end'; count: number }
  /** Index in this window of the edited reference frame, when it lies inside. */
  edited?: number
}

/** The source clip (`v1`, `v2`: frames, audio, fps) and this window's frames padded to the grid by repeating the last one (`vw`). */
export function sourceWindow(g: PromptGraph, video: string, win: Window): Ref {
  g.v1 = { class_type: 'LoadVideo', inputs: { file: annotated(video) } }
  g.v2 = { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } }
  g.vw0 = { class_type: 'ImageFromBatch', inputs: { image: ['v2', 0], batch_index: win.from, length: win.n } }
  return padded(g, 'vw', ['vw0', 0], win.n, win.grid)
}

/** A batch of `n` frames made `grid` long by repeating its last frame. */
function padded(g: PromptGraph, tag: string, frames: Ref, n: number, grid: number): Ref {
  if (grid <= n) return frames
  g[`${tag}p1`] = { class_type: 'ImageFromBatch', inputs: { image: frames, batch_index: LAST, length: 1 } }
  g[`${tag}p2`] = { class_type: 'RepeatImageBatch', inputs: { image: [`${tag}p1`, 0], amount: grid - n } }
  g[tag] = { class_type: 'ImageBatch', inputs: { image1: frames, image2: [`${tag}p2`, 0] } }
  return [tag, 0]
}

/** A batch cut or padded to exactly `n` frames, whatever length it came in: what a workflow made is fitted to the source. */
export function exactly(g: PromptGraph, tag: string, frames: Ref, n: number): Ref {
  g[`${tag}e1`] = { class_type: 'ImageFromBatch', inputs: { image: frames, batch_index: LAST, length: 1 } }
  g[`${tag}e2`] = { class_type: 'RepeatImageBatch', inputs: { image: [`${tag}e1`, 0], amount: n } }
  g[`${tag}e3`] = { class_type: 'ImageBatch', inputs: { image1: frames, image2: [`${tag}e2`, 0] } }
  g[tag] = { class_type: 'ImageFromBatch', inputs: { image: [`${tag}e3`, 0], batch_index: 0, length: n } }
  return [tag, 0]
}

/** The mask video of the mask step, as this window's masks (white = change) padded to the grid. */
export function maskWindow(g: PromptGraph, file: string, win: Window): Ref {
  g.k1 = { class_type: 'LoadVideo', inputs: { file: annotated(file) } }
  g.k2 = { class_type: 'GetVideoComponents', inputs: { video: ['k1', 0] } }
  g.k3 = { class_type: 'ImageFromBatch', inputs: { image: ['k2', 0], batch_index: win.from, length: win.n } }
  const frames = padded(g, 'k4', ['k3', 0], win.n, win.grid)
  g.k5 = { class_type: 'ImageToMask', inputs: { image: frames, channel: 'red' } }
  g.k6 = { class_type: 'ThresholdMask', inputs: { mask: ['k5', 0], value: 0.5 } }
  return ['k6', 0]
}

export const scaled = (g: PromptGraph, id: string, image: Ref, w: number, h: number, method = 'area'): Ref => {
  g[id] = { class_type: 'ImageScale', inputs: { image, upscale_method: method, width: w, height: h, crop: 'disabled' } }
  return [id, 0]
}

/** A mask batch at another size, kept hard. */
export function maskAt(g: PromptGraph, tag: string, mask: Ref, w: number, h: number): Ref {
  g[`${tag}1`] = { class_type: 'MaskToImage', inputs: { mask } }
  scaled(g, `${tag}2`, [`${tag}1`, 0], w, h, 'bilinear')
  g[`${tag}3`] = { class_type: 'ImageToMask', inputs: { image: [`${tag}2`, 0], channel: 'red' } }
  g[tag] = { class_type: 'ThresholdMask', inputs: { mask: [`${tag}3`, 0], value: 0.5 } }
  return [tag, 0]
}

/** A run of frames laid over a batch from index `at`: the batch cut around it and joined again. */
export interface Over { at: number; frames: Ref; count: number }

export function spliced(g: PromptGraph, tag: string, base: Ref, total: number, overs: Over[]): Ref {
  const parts: Ref[] = []
  let at = 0
  overs.filter((o) => o.count > 0).sort((a, b) => a.at - b.at).forEach((o, i) => {
    if (o.at > at) {
      g[`${tag}c${i}`] = { class_type: 'ImageFromBatch', inputs: { image: base, batch_index: at, length: o.at - at } }
      parts.push([`${tag}c${i}`, 0])
    }
    parts.push(o.frames)
    at = o.at + o.count
  })
  if (!parts.length) return base
  if (at < total) {
    g[`${tag}t`] = { class_type: 'ImageFromBatch', inputs: { image: base, batch_index: at, length: total - at } }
    parts.push([`${tag}t`, 0])
  }
  return parts.slice(1).reduce<Ref>((acc, part, i) => {
    g[`${tag}j${i}`] = { class_type: 'ImageBatch', inputs: { image1: acc, image2: part } }
    return [`${tag}j${i}`, 0]
  }, parts[0])
}

/** Frames of another step's result (a video file), `count` from `from`, at `w` × `h`. */
export function stepFrames(g: PromptGraph, tag: string, file: string, from: number, count: number, w: number, h: number): Ref {
  g[`${tag}1`] = { class_type: 'LoadVideo', inputs: { file: annotated(file) } }
  g[`${tag}2`] = { class_type: 'GetVideoComponents', inputs: { video: [`${tag}1`, 0] } }
  g[`${tag}3`] = { class_type: 'ImageFromBatch', inputs: { image: [`${tag}2`, 0], batch_index: from, length: count } }
  return scaled(g, tag, [`${tag}3`, 0], w, h)
}

/** Black frames: the "keep" mask of frames laid over a batch. */
export function blank(g: PromptGraph, id: string, w: number, h: number, count: number, color = 0): Ref {
  g[id] = { class_type: 'EmptyImage', inputs: { width: w, height: h, batch_size: count, color } }
  return [id, 0]
}

export const toImage = (g: PromptGraph, id: string, mask: Ref): Ref => {
  g[id] = { class_type: 'MaskToImage', inputs: { mask } }
  return [id, 0]
}

export const toMask = (g: PromptGraph, id: string, image: Ref): Ref => {
  g[id] = { class_type: 'ImageToMask', inputs: { image, channel: 'red' } }
  return [id, 0]
}

/**
 * The model's frames put back onto the source: cut to the window, at the source's size, through the mask grown by `grow` and faded over
 * `feather` px, with the mask itself fully replaced (a fade alone lets the old picture show through faintly). Without a mask the frames
 * replace the source whole.
 */
export function pasted(g: PromptGraph, frames: Ref, win: Window, size: [number, number], mask: Ref | null, grow: number, feather: number): Ref {
  g.o1 = { class_type: 'ImageFromBatch', inputs: { image: frames, batch_index: 0, length: win.n } }
  const out = scaled(g, 'o2', ['o1', 0], size[0], size[1], 'lanczos')
  if (!mask) return out
  const full = maskAt(g, 'o3', mask, size[0], size[1])
  g.o4 = { class_type: 'GrowMask', inputs: { mask: full, expand: grow, tapered_corners: true } }
  toImage(g, 'o5', ['o4', 0])
  g.o6 = { class_type: 'ImageBlur', inputs: { image: ['o5', 0], blur_radius: feather, sigma: feather / 2 } }
  toMask(g, 'o7', ['o6', 0])
  g.o8 = { class_type: 'MaskComposite', inputs: { destination: ['o7', 0], source: full, x: 0, y: 0, operation: 'add' } }
  toImage(g, 'o9a', ['o8', 0])
  g.o9b = { class_type: 'ImageFromBatch', inputs: { image: ['o9a', 0], batch_index: 0, length: win.n } }
  toMask(g, 'o9', ['o9b', 0])
  g.o10 = { class_type: 'ImageCompositeMasked', inputs: { destination: ['vw0', 0], source: out, x: 0, y: 0, resize_source: false, mask: ['o9', 0] } }
  return ['o10', 0]
}

const PREFIX = 'comfyreel/clipedit'

/** The finished clip with the source's sound and rate, or one window's frames for the join step. */
export function saved(g: PromptGraph, frames: Ref, audio: boolean, whole: boolean): string {
  g.s1 = { class_type: 'CreateVideo', inputs: { images: frames, fps: ['v2', 2], ...(audio && whole ? { audio: ['v2', 1] } : {}) } }
  g.s2 = { class_type: 'SaveVideo', inputs: { video: ['s1', 0], filename_prefix: whole ? PREFIX : `${PREFIX}-part`, format: 'auto', codec: 'auto' } }
  return 's2'
}
