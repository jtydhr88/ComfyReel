import { annotated, loadNamed } from '../../platform/comfy/api'
import { findTarget } from './findTarget'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import { seed } from '../../generation/workflows'
import { resolveCustom } from '../../generation/customWorkflows'
import { fitArea } from '../../platform/snap'
import { subjectMask, type SubjectMark } from './subjectVace'

const FEATHER = 9
const PAD = 8

export async function removeGraph(video: string, marks: SubjectMark[], text: string): Promise<Built> {
  const [vw, vh] = await videoDims(video)
  const [w, h] = fitArea(vw / vh, 1280 * 704, 32)
  const { graph: g, id } = await loadNamed('remove-object-ltx23.api.json', 'video', 'frames', 'prompt', 'sampler', 'resize', 'guide', 'count', 'decode', 'create', 'save')
  g[id.video].inputs.file = annotated(video)
  g[id.prompt].inputs.text = text
  g[id.sampler].inputs.seed = seed()
  Object.assign(g[id.resize].inputs, { 'resize_type.width': w, 'resize_type.height': h, input: ['p3', 0] })
  g[id.count].inputs.image = ['p3', 0]
  Object.assign(g, {
    p1: { class_type: 'ImageFromBatch', inputs: { image: [id.frames, 0], batch_index: -1, length: 1 } },
    p2: { class_type: 'RepeatImageBatch', inputs: { image: ['p1', 0], amount: PAD } },
    p3: { class_type: 'ImageBatch', inputs: { image1: [id.frames, 0], image2: ['p2', 0] } },
    n1: { class_type: 'GetImageSize', inputs: { image: [id.frames, 0] } },
    s1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    v3: { class_type: 'ImageScale', inputs: { image: [id.frames, 0], upscale_method: 'area', width: w, height: h, crop: 'disabled' } },
  })
  Object.assign(g, {
    m1: { class_type: 'MaskToImage', inputs: { mask: subjectMask(g, marks, w, h, ['v3', 0], ['n1', 2]) } },
    q1: { class_type: 'ImageFromBatch', inputs: { image: ['m1', 0], batch_index: -1, length: 1 } },
    q2: { class_type: 'RepeatImageBatch', inputs: { image: ['q1', 0], amount: PAD } },
    q3: { class_type: 'ImageBatch', inputs: { image1: ['m1', 0], image2: ['q2', 0] } },
    q4: { class_type: 'ImageToMask', inputs: { image: ['q3', 0], channel: 'red' } },
    q5: { class_type: 'LTXVInpaintPreprocess', inputs: { images: [id.resize, 0], mask: ['q4', 0] } },
    m2: { class_type: 'ImageScale', inputs: { image: ['m1', 0], upscale_method: 'bilinear', width: vw, height: vh, crop: 'disabled' } },
    m3: { class_type: 'ImageBlur', inputs: { image: ['m2', 0], blur_radius: FEATHER, sigma: FEATHER / 2 } },
    m4: { class_type: 'ImageToMask', inputs: { image: ['m3', 0], channel: 'red' } },
    o1: { class_type: 'ImageFromBatch', inputs: { image: [id.decode, 0], batch_index: 0, length: ['n1', 2] } },
    o2: { class_type: 'ImageScale', inputs: { image: ['o1', 0], upscale_method: 'lanczos', width: vw, height: vh, crop: 'disabled' } },
    o3: { class_type: 'ImageCompositeMasked', inputs: { destination: [id.frames, 0], source: ['o2', 0], x: 0, y: 0, resize_source: false, mask: ['m4', 0] } },
  })
  g[id.guide].inputs.image = ['q5', 0]
  g[id.create].inputs.images = ['o3', 0]
  return { graph: g, result: id.save }
}

export async function removeTarget(video: string, target: string): Promise<Built> {
  const text = `Remove ${target.trim().replace(/[.!]+$/, '')}.`
  const custom = await resolveCustom('removeObject', { video: annotated(video), prompt: text })
  if (custom) return custom
  const boxes = await findTarget(video, target)
  return removeGraph(video, boxes.map((box) => ({ points: [], box, text: '' })), text)
}
