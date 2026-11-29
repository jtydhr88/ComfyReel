import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { loadClip } from '../../platform/comfy/videoClip'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import { snap } from '../../platform/snap'
import { DETR_MODEL } from '../../director3d/sam'

export type Box = [number, number, number, number]

type Ref = [string, number]

const FUN = 'minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors'
const DEPTH_MODEL = 'depth_anything_3_mono_large.safetensors'
const POSE_MODEL = 'sdpose_wholebody_fp16.safetensors'
/** People drawn in a pose video: each one found is read on its own. */
const POSE_PEOPLE = 4

/** A depth map (Depth Anything 3, read at the frames' short side) or the OpenPose-style skeletons of the people (SDPose) of every frame. */
export function capture(g: PromptGraph, key: string, kind: 'depth' | 'pose', image: Ref, short: number): Ref {
  if (kind === 'depth') {
    Object.assign(g, {
      [`${key}m`]: { class_type: 'LoadDA3Model', inputs: { model_name: DEPTH_MODEL, weight_dtype: 'default' } },
      [`${key}i`]: { class_type: 'DA3Inference', inputs: { da3_model: [`${key}m`, 0], image, resolution: snap(short, 14), resize_method: 'lower_bound_resize', mode: 'mono' } },
      [key]: { class_type: 'DA3Render', inputs: { da3_geometry: [`${key}i`, 0], output: 'depth', 'output.normalization': 'v2_style', 'output.apply_sky_clip': false } },
    })
    return [key, 0]
  }
  Object.assign(g, {
    [`${key}m`]: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: POSE_MODEL } },
    [`${key}d`]: { class_type: 'UNETLoader', inputs: { unet_name: DETR_MODEL, weight_dtype: 'default' } },
    [`${key}b`]: { class_type: 'RTDETR_detect', inputs: { model: [`${key}d`, 0], image, threshold: 0.5, class_name: 'person', max_detections: POSE_PEOPLE } },
    [`${key}k`]: { class_type: 'SDPoseKeypointExtractor', inputs: { model: [`${key}m`, 0], vae: [`${key}m`, 2], image, batch_size: 16, bboxes: [`${key}b`, 0] } },
    [key]: {
      class_type: 'SDPoseDrawKeypoints',
      inputs: {
        keypoints: [`${key}k`, 0], draw_body: true, draw_hands: true, draw_face: true, draw_feet: true, stick_width: 4, face_point_size: 2,
        score_threshold: 0.5, draw_head: true,
      },
    },
  })
  return [key, 0]
}

/** The depth or pose video of a clip at 24 frames a second, `op.size` on its short side at most. */
export async function motionGraph(video: string, op: Extract<Op, { type: 'motion' }>): Promise<Built> {
  const [vw, vh] = await videoDims(video)
  const k = Math.min(1, op.size / Math.min(vw, vh))
  const [w, h] = [snap(vw * k, 8), snap(vh * k, 8)]
  const graph: PromptGraph = {}
  const clip = loadClip(graph, 'm1', video, { rate: 24, size: [w, h] })
  Object.assign(graph, {
    ms: { class_type: 'ImageScale', inputs: { image: capture(graph, 'm2', op.kind, clip.frames, Math.min(w, h)), upscale_method: 'lanczos', width: w, height: h, crop: 'disabled' } },
    m3: { class_type: 'CreateVideo', inputs: { images: ['ms', 0], fps: 24 } },
    m4: { class_type: 'SaveVideo', inputs: { video: ['m3', 0], filename_prefix: 'comfyreel/motion', format: 'auto', codec: 'auto' } },
  })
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
