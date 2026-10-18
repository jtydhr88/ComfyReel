import { videoSource } from '../../../generation/ops'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { muteVideo: { type: 'muteVideo' } }
}

export default {
  type: 'muteVideo',
  output: 'video',
  needs: 'video',
  build: (_, inputs) => ({
    graph: {
      ...videoSource(inputs.videos[0]),
      v3: { class_type: 'CreateVideo', inputs: { images: ['v2', 0], fps: ['v2', 2] } },
      v4: { class_type: 'SaveVideo', inputs: { video: ['v3', 0], filename_prefix: 'comfyreel/silent', format: 'auto', codec: 'auto' } },
    },
    result: 'v4',
  }),
  agent: { name: 'mute_video', params: () => ({ type: 'muteVideo' }) },
} satisfies OpDef<'muteVideo'>
