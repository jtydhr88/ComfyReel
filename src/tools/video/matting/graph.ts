import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { openVideo, videoDims } from '../../../platform/media'
import type { Built } from '../../../generation/ops'
import type { Op } from '../../ops'
import { snap } from '../../../platform/snap'

export const GREEN = '#00b140'

const BUDGET = 300e6
const GUESS_FPS = 30
const MASK_LONG = 1024
const SAM = 'sam3.1_multiplex_fp16.safetensors'

export async function hasAudio(src: string): Promise<boolean> {
  const v = await openVideo(src) as HTMLVideoElement & { captureStream(): MediaStream }
  return v.captureStream().getAudioTracks().length > 0
}

export async function mattingGraph(video: string, op: Extract<Op, { type: 'matting' }>): Promise<Built> {
  const [vw, vh, length] = await videoDims(video)
  const k = Math.min(1, Math.sqrt(BUDGET / (Math.max(1, length * GUESS_FPS) * vw * vh)))
  const [w, h] = [snap(vw * k, 8), snap(vh * k, 8)]
  const s = Math.min(1, MASK_LONG / Math.max(w, h))
  const [sw, sh] = [Math.round(w * s), Math.round(h * s)]
  const graph: PromptGraph = {
    m1: { class_type: 'VHS_LoadVideo', inputs: { video: annotated(video), force_rate: 0, custom_width: w, custom_height: h, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1 } },
    m2: { class_type: 'VHS_VideoInfoLoaded', inputs: { video_info: ['m1', 3] } },
    m3: { class_type: 'ImageScale', inputs: { image: ['m1', 0], upscale_method: 'area', width: sw, height: sh, crop: 'disabled' } },
    m7: { class_type: 'InvertMask', inputs: { mask: ['m5', 0] } },
    m8: { class_type: 'ImageCompositeMasked', inputs: { destination: ['m1', 0], source: ['b1', 0], x: 0, y: 0, resize_source: false, mask: ['m7', 0] } },
    m9: {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['m8', 0], frame_rate: ['m2', 0], loop_count: 0, filename_prefix: 'comfyreel/matting', format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 19,
        save_metadata: true, trim_to_audio: false, pingpong: false, save_output: true,
      },
    },
  }
  if (await hasAudio(video)) graph.m9.inputs.audio = ['m1', 2]
  if (!op.target && !op.points.length) {
    graph.m4 = { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: 'birefnet.safetensors' } }
    graph.m5 = { class_type: 'RemoveBackground', inputs: { bg_removal_model: ['m4', 0], image: ['m3', 0] } }
  } else {
    graph.s1 = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: SAM } }
    graph.s2 = { class_type: 'SAM3_VideoTrack', inputs: { images: ['m3', 0], model: ['s1', 0], detection_threshold: 0.4, max_objects: op.points.length ? 1 : 8, detect_interval: 1 } }
    if (op.points.length) {
      graph.s3 = { class_type: 'ImageFromBatch', inputs: { image: ['m3', 0], batch_index: 0, length: 1 } }
      const coords = JSON.stringify(op.points.map(([x, y]) => ({ x: Math.round(x * sw), y: Math.round(y * sh) })))
      graph.s4 = { class_type: 'SAM3_Detect', inputs: { model: ['s1', 0], image: ['s3', 0], threshold: 0.4, refine_iterations: 2, individual_masks: false, positive_coords: coords } }
      graph.s2.inputs.initial_mask = ['s4', 0]
    } else {
      graph.s5 = { class_type: 'CLIPTextEncode', inputs: { clip: ['s1', 1], text: op.target } }
      graph.s2.inputs.conditioning = ['s5', 0]
    }
    graph.m5 = { class_type: 'SAM3_TrackToMask', inputs: { track_data: ['s2', 0], object_indices: '' } }
  }
  if (op.image) {
    graph.b0 = { class_type: 'LoadImage', inputs: { image: annotated(op.image) } }
    graph.b1 = { class_type: 'ImageScale', inputs: { image: ['b0', 0], upscale_method: 'lanczos', width: w, height: h, crop: 'center' } }
  } else if (op.color) graph.b1 = { class_type: 'EmptyImage', inputs: { width: w, height: h, batch_size: 1, color: parseInt(op.color.slice(1), 16) } }
  else {
    graph.m8 = { class_type: 'JoinImageWithAlpha', inputs: { image: ['m1', 0], alpha: ['m7', 0] } }
    Object.assign(graph.m9.inputs, { format: 'video/webm', pix_fmt: 'yuva420p', crf: 20 })
  }
  return { graph, result: 'm9' }
}
