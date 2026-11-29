import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { ask } from '../../platform/llm'
import { loadImage } from '../../platform/media'
import { fill } from '../../platform/prompt'
import nounPrompt from './prompts/edit-noun.md?raw'
import areaPrompt from './prompts/edit-area.md?raw'
import { NOUN_THRESHOLD } from './subjectVace'
import type { Box } from './videoOps'

/** What selects a mark's area on the first frame: a click, a box, or a part named inside the box of the object clicked. */
export type Target = { point: [number, number] } | { box: Box } | { noun: string; scope: Box }

const px = (v: number, size: number) => Math.round(v * size)

export function previewGraph(video: string, target: Target, w: number, h: number, at = 0): PromptGraph {
  const g: PromptGraph = {
    p1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    p2: { class_type: 'VHS_LoadVideo', inputs: { video: annotated(video), force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 1, skip_first_frames: at, select_every_nth: 1 } },
    p3: { class_type: 'SAM3_Detect', inputs: { model: ['p1', 0], image: ['p2', 0], threshold: 0.4, refine_iterations: 2, individual_masks: false } },
    p5: { class_type: 'MaskToImage', inputs: { mask: ['p3', 0] } },
    p6: { class_type: 'PreviewImage', inputs: { images: ['p5', 0] } },
  }
  const box = (b: Box) => ({ x: px(b[0], w), y: px(b[1], h), width: Math.max(1, px(b[2], w)), height: Math.max(1, px(b[3], h)) })
  if ('point' in target) g.p3.inputs.positive_coords = JSON.stringify([{ x: px(target.point[0], w), y: px(target.point[1], h) }])
  else if ('box' in target) {
    g.p4 = { class_type: 'PrimitiveBoundingBox', inputs: box(target.box) }
    g.p3.inputs.bboxes = ['p4', 0]
  } else {
    g.p7 = { class_type: 'CLIPTextEncode', inputs: { clip: ['p1', 1], text: target.noun } }
    g.p4 = { class_type: 'PrimitiveBoundingBox', inputs: box(target.scope) }
    Object.assign(g.p3.inputs, { conditioning: ['p7', 0], bboxes: ['p4', 0], threshold: NOUN_THRESHOLD })
  }
  return g
}

/** The area a target selects on frame `at`, as a white-on-transparent canvas of the video's size, and its box; null when nothing is found. */
export async function firstFrameMask(video: string, target: Target, w: number, h: number, at = 0): Promise<{ mask: HTMLCanvasElement; box: Box } | null> {
  const [file] = await waitForFiles(await queuePrompt(previewGraph(video, target, w, h, at)), 'p6')
  const img = await loadImage(file)
  const mask = document.createElement('canvas')
  mask.width = w
  mask.height = h
  const g = mask.getContext('2d')!
  g.drawImage(img, 0, 0, w, h)
  const data = g.getImageData(0, 0, w, h)
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let i = 0; i < data.data.length; i += 4) {
    const on = data.data[i] >= 128
    data.data.set([255, 255, 255, on ? 255 : 0], i)
    if (!on) continue
    const p = i / 4
    const [x, y] = [p % w, Math.floor(p / w)]
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (x1 < 0) return null
  g.putImageData(data, 0, 0)
  return { mask, box: [x0 / w, y0 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h] }
}

const SYSTEM = fill(nounPrompt)
const AREA_SYSTEM = fill(areaPrompt)

/**
 * What an edit instruction changes, as the short English noun the segmenter knows, and what it becomes in English with its colour first
 * (把灰色西装外套改成红色皮夹克: jacket, a glossy red leather jacket); H3 keeps a colour better when it reads it in English.
 */
export async function editTarget(instruction: string): Promise<{ noun: string; look: string }> {
  const text = await ask(instruction, SYSTEM)
  const found = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { noun?: unknown; look?: unknown }
  const noun = (typeof found.noun === 'string' ? found.noun : '').trim().toLowerCase()
  if (!/^[a-z][a-z -]{0,40}$/.test(noun)) throw new Error(`no noun in "${text}"`)
  return { noun, look: typeof found.look === 'string' ? found.look.trim() : '' }
}

/**
 * What a marked area shows after an edit, as an English description of the picture (窗外改成冬天下雪的街道: outside the window it is now
 * a winter street in heavy snowfall...). H3 draws what it reads; an order in Chinese left the area dark or filled it with something else.
 */
export async function areaLook(instruction: string): Promise<string> {
  const text = await ask(instruction, AREA_SYSTEM)
  const found = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { look?: unknown }
  const look = typeof found.look === 'string' ? found.look.trim() : ''
  if (!look) throw new Error(`no look in "${text}"`)
  return look
}
