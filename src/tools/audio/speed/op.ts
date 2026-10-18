import { annotated } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { speedAudio: { type: 'speedAudio'; rate: number } }
}

export default {
  type: 'speedAudio',
  output: 'audio',
  needs: 'audio',
  build: (op, inputs) => ({
    graph: {
      a1: { class_type: 'LoadAudio', inputs: { audio: annotated(inputs.audios[0]) } },
      a2: { class_type: 'ComfyReelSpeed', inputs: { audio: ['a1', 0], rate: op.rate } },
      a3: { class_type: 'SaveAudio', inputs: { audio: ['a2', 0], filename_prefix: 'comfyreel/audio' } },
    },
    result: 'a3',
  }),
} satisfies OpDef<'speedAudio'>
