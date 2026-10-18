import { ratioOf } from '../../../generation/models'
import { toResolution } from '../../../generation/ops'
import { editGraph } from '../../../generation/workflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { mood: { type: 'mood'; refs: string[]; count: number; ratio: string; resolution: string } }
}

export default {
  type: 'mood',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  async build(op, inputs, extra) {
    const built = await editGraph(inputs.images[0], extra, op.refs)
    const { graph: g, id } = built
    if (op.count > 1) {
      g.c1 = { class_type: 'RepeatLatentBatch', inputs: { samples: g[id.sampler].inputs.latent_image, amount: op.count } }
      g[id.sampler].inputs.latent_image = ['c1', 0]
    }
    toResolution(g, built.result, ratioOf(op.ratio), op.resolution)
    return built
  },
} satisfies OpDef<'mood'>
