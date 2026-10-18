import { annotated } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { trimVideo: { type: 'trimVideo'; start: number; duration: number } }
}

export default {
  type: 'trimVideo',
  output: 'video',
  needs: 'video',
  build: (op, inputs) => ({
    graph: {
      v1: { class_type: 'LoadVideo', inputs: { file: annotated(inputs.videos[0]) } },
      v2: { class_type: 'Video Slice', inputs: { video: ['v1', 0], start_time: op.start, duration: op.duration, strict_duration: false } },
      v3: { class_type: 'SaveVideo', inputs: { video: ['v2', 0], filename_prefix: 'comfyreel/trim', format: 'auto', codec: 'auto' } },
    },
    result: 'v3',
  }),
  agent: { name: 'trim_video', params: (p) => ({ type: 'trimVideo', start: Number(p.start) || 0, duration: Number(p.duration) || 0 }) },
} satisfies OpDef<'trimVideo'>
