import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { videoDims } from '../../../platform/media'
import { snap } from '../../../platform/snap'
import type { OpDef } from '../../ops'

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
    const graph: PromptGraph = {
      v1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
      v2: { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } },
      v3: { class_type: 'ImageScaleBy', inputs: { image: ['v2', 0], upscale_method: 'area', scale_by: k / 4 } },
      v4: { class_type: 'UpscaleModelLoader', inputs: { model_name: '4x-UltraSharp.pth' } },
      v5: { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['v4', 0], image: ['v3', 0] } },
      v6: { class_type: 'ImageScale', inputs: { image: ['v5', 0], upscale_method: 'lanczos', width: snap(w * k, 2), height: snap(h * k, 2), crop: 'disabled' } },
      v7: { class_type: 'CreateVideo', inputs: { images: ['v6', 0], audio: ['v2', 1], fps: ['v2', 2] } },
      v8: { class_type: 'SaveVideo', inputs: { video: ['v7', 0], filename_prefix: 'comfyreel/upscale', format: 'auto', codec: 'auto' } },
    }
    return { graph, result: 'v8' }
  },
  agent: { name: 'video_upscale', params: (p) => ({ type: 'videoUpscale', long: Number(p.long) || 1920 }) },
} satisfies OpDef<'videoUpscale'>
