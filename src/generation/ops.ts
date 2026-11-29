import { annotated, type PromptGraph } from '../platform/comfy/api'
import { imageDims } from '../platform/media'
import { AUTO_RATIO, ratioOf } from './models'
import { fitArea } from '../platform/snap'
import { editBase } from './base'
import { rewire } from './customNeeds'
import { fillPrompt, toolPrompt } from './toolPrompts'
import { INPAINT_PROMPT } from '../tools/image/prompts'
import type { ChainPlan, JobOutput } from '../canvas/store'

export interface Built { graph: PromptGraph; result: string; runOn?: string; chain?: ChainPlan; outputs?: JobOutput[] }

export const chained = (chain: ChainPlan): Built => ({ graph: {}, result: '', chain })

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

const FEATHER = 16

export async function maskedEdit(image: string, mask: string, refs: string[], count: number, prompt: string, tool?: string) {
  const built = await editBase({ image, prompt, refs, count, tool })
  const { graph: g, result } = built
  const source: [string, number] = [built.image!, 0]
  Object.assign(g, {
    m1: { class_type: 'LoadImageMask', inputs: { image: annotated(mask), channel: 'alpha' } },
    m2: { class_type: 'GrowMask', inputs: { mask: ['m1', 0], expand: FEATHER, tapered_corners: true } },
    // a soft edge, so the regenerated patch fades into the picture instead of showing its outline on plain backgrounds
    m6: { class_type: 'MaskToImage', inputs: { mask: ['m2', 0] } },
    m7: { class_type: 'ImageBlur', inputs: { image: ['m6', 0], blur_radius: FEATHER, sigma: FEATHER / 2 } },
    m8: { class_type: 'ImageToMask', inputs: { image: ['m7', 0], channel: 'red' } },
    // the blurred mask stays a little under 1 inside, which lets the old content show through faintly: the marked area itself is replaced fully
    m9: { class_type: 'MaskComposite', inputs: { destination: ['m8', 0], source: ['m1', 0], x: 0, y: 0, operation: 'add' } },
    m3: { class_type: 'GetImageSize', inputs: { image: source } },
    m4: { class_type: 'ImageScale', inputs: { image: g[result].inputs.images, upscale_method: 'lanczos', width: ['m3', 0], height: ['m3', 1], crop: 'disabled' } },
    m5: { class_type: 'ImageCompositeMasked', inputs: { destination: source, source: ['m4', 0], x: 0, y: 0, resize_source: false, mask: ['m9', 0] } },
  })
  g[result].inputs.images = ['m5', 0]
  if (count > 1) {
    g.c2 = { class_type: 'RepeatImageBatch', inputs: { image: source, amount: count } }
    g.m5.inputs.destination = ['c2', 0]
  }
  return built
}

export async function inpaintGraph(image: string, op: { mask: string; refs?: string[]; count?: number; ratio?: string; resolution?: string }, prompt: string, tool = 'inpaint'): Promise<Built> {
  const built = await maskedEdit(image, op.mask, op.refs ?? [], op.count ?? 1, fillPrompt(toolPrompt('inpaint', INPAINT_PROMPT), { 0: prompt }), tool)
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

const NEUTRAL_GREY = 0x808080

/** Makes an edit opaque: transparent parts of a LoadImage input reach the model as neutral grey (its MASK output is the transparency),
 * and the result drops the alpha channel the Qwen Image 2.1 VAE can decode. */
export function opaqueEdit(g: PromptGraph, inner: string[], loader: string, save: string) {
  if (g[loader]?.class_type === 'LoadImage') {
    Object.assign(g, {
      op2: { class_type: 'GetImageSize', inputs: { image: [loader, 0] } },
      op3: { class_type: 'EmptyImage', inputs: { width: ['op2', 0], height: ['op2', 1], batch_size: 1, color: NEUTRAL_GREY } },
      op4: { class_type: 'InvertMask', inputs: { mask: [loader, 1] } },
      op5: { class_type: 'ImageCompositeMasked', inputs: { destination: ['op3', 0], source: [loader, 0], x: 0, y: 0, resize_source: false, mask: ['op4', 0] } },
    })
    rewire(g, inner, loader, ['op5', 0])
  }
  g.op6 = { class_type: 'SplitImageWithAlpha', inputs: { image: g[save].inputs.images } }
  g[save].inputs.images = ['op6', 0]
}
