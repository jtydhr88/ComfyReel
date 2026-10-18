import { videoSource } from '../../../generation/ops'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { extractAudio: { type: 'extractAudio' } }
}

export default {
  type: 'extractAudio',
  output: 'audio',
  needs: 'video',
  build: (_, inputs) => ({
    graph: {
      ...videoSource(inputs.videos[0]),
      v3: { class_type: 'SaveAudio', inputs: { audio: ['v2', 1], filename_prefix: 'comfyreel/audio' } },
    },
    result: 'v3',
  }),
  agent: { name: 'extract_audio', params: () => ({ type: 'extractAudio' }) },
} satisfies OpDef<'extractAudio'>
