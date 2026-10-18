import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import { snap } from '../../platform/snap'

export type Box = [number, number, number, number]

const FUN = 'minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors'
const FEATHER = 24

export function capture(kind: 'depth' | 'pose', image: [string, number], short: number): PromptGraph[string] {
  const resolution = snap(short, 64)
  return kind === 'depth'
    ? { class_type: 'DepthAnythingV2Preprocessor', inputs: { image, ckpt_name: 'depth_anything_v2_vitl.pth', resolution } }
    : {
      class_type: 'DWPreprocessor',
      inputs: {
        image, detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable', resolution,
        bbox_detector: 'yolox_l.onnx', pose_estimator: 'dw-ll_ucoco_384_bs5.torchscript.pt', scale_stick_for_xinsr_cn: 'disable',
      },
    }
}

export async function motionGraph(video: string, op: Extract<Op, { type: 'motion' }>): Promise<Built> {
  const [vw, vh] = await videoDims(video)
  const k = Math.min(1, op.size / Math.min(vw, vh))
  const [w, h] = [snap(vw * k, 8), snap(vh * k, 8)]
  const graph: PromptGraph = {
    m1: { class_type: 'VHS_LoadVideo', inputs: { video: annotated(video), force_rate: 24, custom_width: w, custom_height: h, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1 } },
    m2: capture(op.kind, ['m1', 0], Math.min(w, h)),
    m3: { class_type: 'CreateVideo', inputs: { images: ['m2', 0], fps: 24 } },
    m4: { class_type: 'SaveVideo', inputs: { video: ['m3', 0], filename_prefix: 'comfyreel/motion', format: 'auto', codec: 'auto' } },
  }
  return { graph, result: 'm4' }
}

export function withControl({ graph, result }: Built, control: string): Built {
  const ids = Object.keys(graph)
  const guider = ids.find((id) => graph[id].class_type === 'BasicGuider')!
  const unet = ids.find((id) => graph[id].class_type === 'UNETLoader')!
  if (!String(graph[unet].inputs.unet_name).includes('fl2va')) return { graph, result }
  const vae = ids.find((id) => graph[id].class_type === 'VAELoader' && String(graph[id].inputs.vae_name).includes('video'))!
  Object.assign(graph, {
    cv1: { class_type: 'LoadVideo', inputs: { file: annotated(control) } },
    cv2: { class_type: 'GetVideoComponents', inputs: { video: ['cv1', 0] } },
    cv3: { class_type: 'ModelPatchLoader', inputs: { name: FUN } },
    cv4: {
      class_type: 'MiniMaxH3FunControlNetApply',
      inputs: {
        model: graph[guider].inputs.model,
        model_patch: ['cv3', 0],
        vae: [vae, 0],
        strength: 1,
        start_percent: 0,
        end_percent: 1,
        control_video: ['cv2', 0],
      },
    },
  })
  graph[guider].inputs.model = ['cv4', 0]
  return { graph, result }
}

export function keepOnlyBoxes(g: PromptGraph, id: Record<'frames' | 'length' | 'create', string>, boxes: Box[], width: number, height: number) {
  g.rk0 = { class_type: 'SolidMask', inputs: { value: 0, width, height } }
  boxes.forEach(([x, y, w, h], i) => {
    const [x0, y0] = [Math.max(0, Math.round(x * width) - FEATHER), Math.max(0, Math.round(y * height) - FEATHER)]
    const [x1, y1] = [Math.min(width, Math.round((x + w) * width) + FEATHER), Math.min(height, Math.round((y + h) * height) + FEATHER)]
    g[`rk${i}s`] = { class_type: 'SolidMask', inputs: { value: 1, width: x1 - x0, height: y1 - y0 } }
    g[`rk${i}f`] = { class_type: 'FeatherMask', inputs: { mask: [`rk${i}s`, 0], left: FEATHER, top: FEATHER, right: FEATHER, bottom: FEATHER } }
    g[`rk${i + 1}`] = { class_type: 'MaskComposite', inputs: { destination: [`rk${i}`, 0], source: [`rk${i}f`, 0], x: x0, y: y0, operation: 'add' } }
  })
  g.rkf = { class_type: 'ImageFromBatch', inputs: { image: [id.frames, 0], batch_index: 0, length: [id.length, 1] } }
  g.rkc = { class_type: 'ImageCompositeMasked', inputs: { destination: ['rkf', 0], source: g[id.create].inputs.images, x: 0, y: 0, resize_source: false, mask: [`rk${boxes.length}`, 0] } }
  g[id.create].inputs.images = ['rkc', 0]
}
