import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import { snap } from '../../platform/snap'

export type Box = [number, number, number, number]

const FUN = 'minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors'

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
    ms: { class_type: 'ImageScale', inputs: { image: ['m2', 0], upscale_method: 'lanczos', width: w, height: h, crop: 'disabled' } },
    m3: { class_type: 'CreateVideo', inputs: { images: ['ms', 0], fps: 24 } },
    m4: { class_type: 'SaveVideo', inputs: { video: ['m3', 0], filename_prefix: 'comfyreel/motion', format: 'auto', codec: 'auto' } },
  }
  return { graph, result: 'm4' }
}

export function withControl({ graph, result }: Built, control: string, strength = 1): Built {
  const ids = Object.keys(graph)
  const guider = ids.find((id) => graph[id].class_type === 'BasicGuider')!
  const unet = ids.find((id) => graph[id].class_type === 'UNETLoader')!
  if (!String(graph[unet].inputs.unet_name).includes('minimax_h3')) return { graph, result }
  const vae = ids.find((id) => graph[id].class_type === 'VAELoader' && String(graph[id].inputs.vae_name).includes('video'))!
  const sized = ids.find((id) => typeof graph[id].inputs.width === 'number' && typeof graph[id].inputs.height === 'number' && /MiniMaxH3/.test(graph[id].class_type))
  if (!sized) return { graph, result }
  Object.assign(graph, {
    cv1: { class_type: 'LoadVideo', inputs: { file: annotated(control) } },
    cv2: { class_type: 'GetVideoComponents', inputs: { video: ['cv1', 0] } },
    cv5: { class_type: 'ImageScale', inputs: { image: ['cv2', 0], upscale_method: 'lanczos', width: graph[sized].inputs.width, height: graph[sized].inputs.height, crop: 'center' } },
    cv3: { class_type: 'ModelPatchLoader', inputs: { name: FUN } },
    cv4: {
      class_type: 'MiniMaxH3FunControlNetApply',
      inputs: {
        model: graph[guider].inputs.model,
        model_patch: ['cv3', 0],
        vae: [vae, 0],
        strength,
        start_percent: 0,
        end_percent: 1,
        control_video: ['cv5', 0],
      },
    },
  })
  graph[guider].inputs.model = ['cv4', 0]
  return { graph, result }
}
