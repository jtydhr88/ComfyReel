import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { videoDims } from '../../../platform/media'
import { snap } from '../../../platform/snap'
import { customGraph, resizeVideoTo } from '../../../generation/customWorkflows'
import type { OpDef } from '../../ops'

const FRAMES_AT_ONCE = 4

declare module '../../ops' {
  interface ToolOps { videoUpscale: { type: 'videoUpscale'; long: number } }
}

export default {
  type: 'videoUpscale',
  output: 'video',
  needs: 'video',
  async build(op, inputs) {
    const video = inputs.videos[0]
    const [w, h] = await videoDims(video)
    const k = op.long / Math.max(w, h)
    const custom = await customGraph('videoUpscale', { video: annotated(video) }, resizeVideoTo(snap(w * k, 2), snap(h * k, 2)))
    if (custom) return custom
    // the model works on the whole frames as they are and its 4x result is scaled down to the size asked for, a few frames at a time:
    // only the target-size frames are kept, and a cancel lands between two groups (ComfyUI stops a job only where a node checks for it)
    const graph: PromptGraph = {
      v1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
      v2: { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } },
      v4: { class_type: 'UpscaleModelLoader', inputs: { model_name: '4x-UltraSharp.pth' } },
      v5: { class_type: 'ComfyReelUpscaleFrames', inputs: { upscale_model: ['v4', 0], images: ['v2', 0], width: snap(w * k, 2), height: snap(h * k, 2), per_batch: FRAMES_AT_ONCE } },
      v7: { class_type: 'CreateVideo', inputs: { images: ['v5', 0], audio: ['v2', 1], fps: ['v2', 2] } },
      v8: { class_type: 'SaveVideo', inputs: { video: ['v7', 0], filename_prefix: 'comfyreel/upscale', format: 'auto', codec: 'auto' } },
    }
    return { graph, result: 'v8' }
  },
  agent: { name: 'video_upscale', params: (p) => ({ type: 'videoUpscale', long: Number(p.long) || 1920 }) },
} satisfies OpDef<'videoUpscale'>
