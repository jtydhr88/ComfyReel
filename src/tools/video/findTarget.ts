import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { bounds } from '../image/facePick'
import { loadImage } from '../../platform/media'
import type { Box } from './videoOps'

const SPOT = 'left|right|top|upper|bottom|lower|middle|center|centre|central|largest|biggest|smallest'
const PLACE = new RegExp(String.raw`\b(?:(?:on|at|to|in|from)\s+)?(?:the\s+)?(?:far\s+)?(?:${SPOT})(?:most|-hand)?` +
  String.raw`(?:\s+(?:side|one|corner|part|half))?(?:\s+of\s+the\s+(?:frame|image|video|screen|shot|picture))?\b`, 'gi')

const SPOTS: [RegExp, (b: Box) => number][] = [
  [/\bleft/i, ([x, , w]) => x + w / 2],
  [/\bright/i, ([x, , w]) => -(x + w / 2)],
  [/\b(?:top|upper)/i, ([, y, , h]) => y + h / 2],
  [/\b(?:bottom|lower)/i, ([, y, , h]) => -(y + h / 2)],
  [/\b(?:middle|center|centre|central)\b/i, ([x, y, w, h]) => Math.hypot(x + w / 2 - 0.5, y + h / 2 - 0.5)],
  [/\b(?:largest|biggest)\b/i, ([, , w, h]) => -w * h],
  [/\bsmallest\b/i, ([, , w, h]) => w * h],
]

function nounOf(target: string): string {
  const noun = target.replace(PLACE, ' ').replace(/^\s*(?:please\s+)?(?:remove|erase|delete)\s+/i, '').replace(/[.!]+\s*$/, '').replace(/\s+/g, ' ').trim().replace(/^(?:the|a|an)\s+/i, '')
  return noun || target.trim()
}

function pick(target: string, boxes: Box[]): Box[] {
  const spots = SPOTS.filter(([re]) => re.test(target.match(PLACE)?.join(' ') ?? ''))
  if (!spots.length) return boxes
  const score = (b: Box) => spots.reduce((a, [, f]) => a + f(b), 0)
  return [boxes.reduce((best, b) => (score(b) < score(best) ? b : best))]
}

function findGraph(video: string, noun: string): PromptGraph {
  return {
    t1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    t2: { class_type: 'VHS_LoadVideo', inputs: { video: annotated(video), force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 1, skip_first_frames: 0, select_every_nth: 1 } },
    t3: { class_type: 'CLIPTextEncode', inputs: { clip: ['t1', 1], text: `${noun}:8` } },
    t4: { class_type: 'SAM3_Detect', inputs: { model: ['t1', 0], image: ['t2', 0], conditioning: ['t3', 0], threshold: 0.4, refine_iterations: 2, individual_masks: true } },
    t5: { class_type: 'MaskToImage', inputs: { mask: ['t4', 0] } },
    t6: { class_type: 'PreviewImage', inputs: { images: ['t5', 0] } },
  }
}

export async function findTarget(video: string, target: string): Promise<Box[]> {
  const files = await waitForFiles(await queuePrompt(findGraph(video, nounOf(target))), 't6')
  const boxes = (await Promise.all(files.map(async (f) => bounds(await loadImage(f))))).flatMap((b): Box[] => (b && b.w * b.h > 0.0005 ? [[b.x, b.y, b.w, b.h]] : []))
  if (!boxes.length) throw new Error(`could not find ${target} in the first frame`)
  return pick(target, boxes)
}
