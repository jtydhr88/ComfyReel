import { annotated } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { trimAudio: { type: 'trimAudio'; start: number; duration: number } }
}

export default {
  type: 'trimAudio',
  output: 'audio',
  needs: 'audio',
  build: (op, inputs) => ({
    graph: {
      a1: { class_type: 'LoadAudio', inputs: { audio: annotated(inputs.audios[0]) } },
      a2: { class_type: 'TrimAudioDuration', inputs: { audio: ['a1', 0], start_index: op.start, duration: op.duration } },
      a3: { class_type: 'SaveAudio', inputs: { audio: ['a2', 0], filename_prefix: 'comfyreel/audio' } },
    },
    result: 'a3',
  }),
} satisfies OpDef<'trimAudio'>
