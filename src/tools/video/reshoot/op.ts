import { reshootGraph } from '../videoEdit'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { reshoot: { type: 'reshoot'; segments: { start: number; end: number; first: string; last: string }[] } }
}

export default {
  type: 'reshoot',
  output: 'video',
  needs: 'video',
  readsPrompt: true,
  build: (op, inputs, extra) => reshootGraph(inputs.videos[0], op, extra),
} satisfies OpDef<'reshoot'>
