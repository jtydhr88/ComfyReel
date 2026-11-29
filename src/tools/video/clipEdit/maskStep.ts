import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import type { Built } from '../../../generation/ops'
import { NOUN_THRESHOLD } from '../subjectVace'
import type { Box } from '../videoOps'
import { toImage, toMask, type Ref } from './pieces'
import type { ClipPlan, PartMark } from './plan'

const SAM = 'sam3.1_multiplex_fp16.safetensors'
/** The people in front are cut out of the region a little inside their outline, so the old background does not stay around their hair. */
const FRONT_INSET = 3
const MASK_PREFIX = 'comfyreel/clipedit-mask'

const pixelBox = ([x, y, bw, bh]: Box, w: number, h: number) => ({ x: Math.round(x * w), y: Math.round(y * h), width: Math.max(1, Math.round(bw * w)), height: Math.max(1, Math.round(bh * h)) })

/** A marked part on the reference frame: the part named inside the clicked object's box, else the click or the box itself. */
function detect(g: PromptGraph, m: PartMark, i: number, [w, h]: [number, number]): Ref {
  g[`d${i}`] = { class_type: 'SAM3_Detect', inputs: { model: ['s1', 0], image: ['rf', 0], threshold: 0.4, refine_iterations: 2, individual_masks: false } }
  if (m.noun) {
    g[`d${i}t`] = { class_type: 'CLIPTextEncode', inputs: { clip: ['s1', 1], text: m.noun } }
    Object.assign(g[`d${i}`].inputs, { conditioning: [`d${i}t`, 0], threshold: NOUN_THRESHOLD })
  }
  const box = m.scope ?? m.box
  if (box) {
    g[`d${i}b`] = { class_type: 'PrimitiveBoundingBox', inputs: pixelBox(box, w, h) }
    g[`d${i}`].inputs.bboxes = [`d${i}b`, 0]
  } else if (!m.noun) g[`d${i}`].inputs.positive_coords = JSON.stringify(m.points.map(([x, y]) => ({ x: Math.round(x * w), y: Math.round(y * h) })))
  return [`d${i}`, 0]
}

const loaded = (g: PromptGraph, id: string, file: string): Ref => {
  g[id] = { class_type: 'LoadImageMask', inputs: { image: annotated(file), channel: 'red' } }
  return [id, 0]
}

/** Objects given on the reference frame followed through the clip, forwards from it and, when it is not the first frame, backwards too. */
function tracked(g: PromptGraph, tag: string, plan: ClipPlan, objects: Ref[]): Ref {
  const { at, frames: n } = plan
  g[`${tag}i`] = { class_type: 'BatchMasksNode', inputs: Object.fromEntries(objects.map((o, i) => [`masks.mask${i}`, o])) }
  const run = (key: string, images: Ref): Ref => {
    g[`${tag}${key}t`] = {
      class_type: 'SAM3_VideoTrack',
      inputs: { images, model: ['s1', 0], detection_threshold: 0.4, max_objects: objects.length, detect_interval: 1, initial_mask: [`${tag}i`, 0] },
    }
    g[`${tag}${key}m`] = { class_type: 'SAM3_TrackToMask', inputs: { track_data: [`${tag}${key}t`, 0], object_indices: '' } }
    return [`${tag}${key}m`, 0]
  }
  g[`${tag}f`] = { class_type: 'ImageFromBatch', inputs: { image: ['v2', 0], batch_index: at, length: n - at } }
  const forward = run('a', [`${tag}f`, 0])
  if (!at) return forward
  g[`${tag}b`] = { class_type: 'ImageFromBatch', inputs: { image: ['v2', 0], batch_index: 0, length: at + 1 } }
  g[`${tag}r`] = { class_type: 'ComfyReelReverseFrames', inputs: { images: [`${tag}b`, 0] } }
  const back = toImage(g, `${tag}bi`, run('b', [`${tag}r`, 0]))
  g[`${tag}br`] = { class_type: 'ComfyReelReverseFrames', inputs: { images: back } }
  g[`${tag}bc`] = { class_type: 'ImageFromBatch', inputs: { image: [`${tag}br`, 0], batch_index: 0, length: at } }
  g[`${tag}j`] = { class_type: 'ImageBatch', inputs: { image1: [`${tag}bc`, 0], image2: toImage(g, `${tag}fi`, forward) } }
  return toMask(g, `${tag}m`, [`${tag}j`, 0])
}

/** One still mask for every frame of the clip. */
function held(g: PromptGraph, mask: Ref, n: number): Ref {
  g.hr = { class_type: 'RepeatImageBatch', inputs: { image: toImage(g, 'hi', mask), amount: n } }
  return toMask(g, 'hm', ['hr', 0])
}

/**
 * The area to change in every frame, saved as a mask video (white = change) for the step that applies the edit. Marked parts are found
 * on the reference frame and tracked. A changed region stays where it is (the camera stands still: a moving one is turned away before),
 * and the people in front of it are tracked and cut out frame by frame, so they stay as they are.
 */
export function maskGraph(plan: ClipPlan): Built {
  const g: PromptGraph = {
    s1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: SAM } },
    v1: { class_type: 'LoadVideo', inputs: { file: annotated(plan.video) } },
    v2: { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } },
    rf: { class_type: 'ImageFromBatch', inputs: { image: ['v2', 0], batch_index: plan.at, length: 1 } },
  }
  let area: Ref
  if (plan.parts?.length) area = tracked(g, 'pt', plan, plan.parts.map((m, i) => detect(g, m, i, plan.size)))
  else area = held(g, loaded(g, 'rl', plan.footprint ?? plan.region!), plan.frames)
  if (plan.front?.length && !plan.parts?.length) {
    const people = tracked(g, 'fp', plan, plan.front.map((f, i) => loaded(g, `fl${i}`, f)))
    g.fg = { class_type: 'GrowMask', inputs: { mask: people, expand: -FRONT_INSET, tapered_corners: true } }
    g.fs = { class_type: 'MaskComposite', inputs: { destination: area, source: ['fg', 0], x: 0, y: 0, operation: 'subtract' } }
    area = ['fs', 0]
  }
  g.o1 = { class_type: 'CreateVideo', inputs: { images: toImage(g, 'o0', area), fps: ['v2', 2] } }
  g.o2 = { class_type: 'SaveVideo', inputs: { video: ['o1', 0], filename_prefix: MASK_PREFIX, format: 'auto', codec: 'auto' } }
  return { graph: g, result: 'o2' }
}
