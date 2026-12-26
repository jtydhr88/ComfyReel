import type { MotionNode } from '../../../canvas/store'
import { filmBuilt } from '../../../motion/film'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { film: { type: 'film' } }
}

export default {
  type: 'film',
  output: 'video',
  needs: null,
  build: (_, __, ___, node) => filmBuilt(node as MotionNode),
} satisfies OpDef<'film', 'video'>
