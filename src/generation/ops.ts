import { annotated, type PromptGraph } from '../platform/comfy/api'
import { imageDims } from '../platform/media'
import { AUTO_RATIO, ratioOf } from './models'
import { fitArea } from '../platform/snap'
import { editGraph } from './workflows'

export interface Built { graph: PromptGraph; result: string }

const AREAS: Record<string, number> = { '1K': 1024 ** 2, '2K': 2048 ** 2, '4K': 4096 ** 2 }

export function toOutput(g: PromptGraph, save: string, [width, height]: [number, number], sharpen: boolean) {
  let image = g[save].inputs.images
  if (sharpen) {
    g.o1 = { class_type: 'UpscaleModelLoader', inputs: { model_name: '4x-UltraSharp.pth' } }
    g.o2 = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['o1', 0], image } }
    image = ['o2', 0]
  }
  g.o3 = { class_type: 'ImageScale', inputs: { image, upscale_method: 'lanczos', width, height, crop: 'center' } }
  g[save].inputs.images = ['o3', 0]
}

export const toResolution = (g: PromptGraph, save: string, aspect: number, resolution: string) => toOutput(g, save, fitArea(aspect, AREAS[resolution], 16), resolution === '4K')

export const aspectOf = (ratio: string | undefined, w: number, h: number) => (!ratio || ratio === AUTO_RATIO ? w / h : ratioOf(ratio))

export function repeat(g: PromptGraph, sampler: string, count: number, node: string, input: string) {
  if (count < 2) return
  g.c1 = { class_type: 'RepeatLatentBatch', inputs: { samples: g[sampler].inputs.latent_image, amount: count } }
  g.c2 = { class_type: 'RepeatImageBatch', inputs: { image: g[node].inputs[input], amount: count } }
  g[sampler].inputs.latent_image = ['c1', 0]
  g[node].inputs[input] = ['c2', 0]
}

export async function maskedEdit(image: string, mask: string, refs: string[], count: number, prompt: string) {
  const built = await editGraph(image, prompt, refs)
  const { graph: g, id } = built
  Object.assign(g, {
    m1: { class_type: 'LoadImageMask', inputs: { image: annotated(mask), channel: 'alpha' } },
    m2: { class_type: 'GrowMask', inputs: { mask: ['m1', 0], expand: 8, tapered_corners: true } },
    m3: { class_type: 'GetImageSize', inputs: { image: [id.image, 0] } },
    m4: { class_type: 'ImageScale', inputs: { image: [id.decode, 0], upscale_method: 'lanczos', width: ['m3', 0], height: ['m3', 1], crop: 'disabled' } },
    m5: { class_type: 'ImageCompositeMasked', inputs: { destination: [id.image, 0], source: ['m4', 0], x: 0, y: 0, resize_source: false, mask: ['m2', 0] } },
  })
  g[id.save].inputs.images = ['m5', 0]
  repeat(g, id.sampler, count, 'm5', 'destination')
  return built
}

export async function inpaintGraph(image: string, op: { mask: string; refs?: string[]; count?: number; ratio?: string; resolution?: string }, prompt: string): Promise<Built> {
  const built = await maskedEdit(image, op.mask, op.refs ?? [], op.count ?? 1, `Change only the marked region: ${prompt}. Keep everything else exactly the same.`)
  if (op.resolution) {
    const [w, h] = await imageDims(image)
    toResolution(built.graph, built.result, aspectOf(op.ratio, w, h), op.resolution)
  }
  return built
}

export function videoSource(video: string): PromptGraph {
  return {
    v1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
    v2: { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } },
  }
}

export function samGraph(image: string, target: { points: { x: number; y: number }[] } | { box: { x: number; y: number; width: number; height: number } }): Built {
  const graph: PromptGraph = {
    s1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    s2: { class_type: 'LoadImage', inputs: { image: annotated(image) } },
    s4: { class_type: 'SAM3_Detect', inputs: { model: ['s1', 0], image: ['s2', 0], threshold: 0.4, refine_iterations: 2, individual_masks: false } },
    s5: { class_type: 'MaskToImage', inputs: { mask: ['s4', 0] } },
    s6: { class_type: 'PreviewImage', inputs: { images: ['s5', 0] } },
  }
  if ('box' in target) graph.s4.inputs.bboxes = target.box
  else graph.s4.inputs.positive_coords = JSON.stringify(target.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })))
  return { graph, result: 's6' }
}
