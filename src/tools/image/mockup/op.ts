import { editGraph } from '../../../generation/workflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { mockup: { type: 'mockup'; baked: string } }
}

const PRINTED = 'Make the printed design look naturally printed on the product: follow its folds, curvature, fabric or material texture and lighting. ' +
  'Keep the design content and position, the product and the background unchanged.'

export default {
  type: 'mockup',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  build: (op, _, extra) => editGraph(op.baked, `${PRINTED} ${extra}`.trim()),
} satisfies OpDef<'mockup'>
