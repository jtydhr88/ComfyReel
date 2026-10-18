import { removeGraph } from '../removeObject'
import { subjectGraph } from '../subjectVace'
import type { Box } from '../videoOps'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { subjectEdit: { type: 'subjectEdit'; marks: { points: [number, number][]; box?: Box; mask?: string; text: string; image?: string }[]; remove?: boolean } }
}

export default {
  type: 'subjectEdit',
  output: 'video',
  needs: 'video',
  build: (op, inputs) => (op.remove ? removeGraph(inputs.videos[0], op.marks, 'Remove the marked object.') : subjectGraph(inputs.videos[0], op)),
} satisfies OpDef<'subjectEdit'>
