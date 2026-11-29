import { inpaintGraph } from '../../../generation/ops'
import { moveNodes } from '../moveObject'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { moveObject: { type: 'moveObject'; hole: string; layer: string; mask?: string; refs?: string[] } }
}

export default {
  type: 'moveObject',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  async build(op, inputs, extra) {
    const image = inputs.images[0]
    const { mv9, ...nodes } = moveNodes(image, op)
    if (!op.mask) return { graph: { ...nodes, mv9, s: { class_type: 'SaveImage', inputs: { filename_prefix: 'comfyreel/move', images: ['mv9', 0] } } }, result: 's' }
    const built = await inpaintGraph(image, { mask: op.mask, refs: op.refs }, extra, 'element')
    Object.assign(built.graph, nodes, { 11: mv9 })
    return built
  },
} satisfies OpDef<'moveObject'>
