import { imageDims } from '../../../platform/media'
import { toOutput } from '../../../generation/ops'
import { editGraph } from '../../../generation/workflows'
import { relightPrompt, type Relight } from '../relight'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { relight: { type: 'relight' } & Relight }
}

export default {
  type: 'relight',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  async build(op, inputs, extra) {
    const image = inputs.images[0]
    const built = await editGraph(image, relightPrompt(op, extra), op.ref ? [op.ref] : [])
    const { graph: g, id } = built
    toOutput(g, built.result, await imageDims(image), false)
    if (!op.ref) return built
    g.rl1 = { class_type: 'ImageScale', inputs: { image: ['r0', 0], upscale_method: 'area', width: 12, height: 12, crop: 'center' } }
    g.rl2 = { class_type: 'ImageScale', inputs: { image: ['rl1', 0], upscale_method: 'bilinear', width: 512, height: 512, crop: 'disabled' } }
    g[id.prompt].inputs['images.image_2'] = ['rl2', 0]
    return built
  },
  agent: { name: 'relight', params: (p) => ({ type: 'relight', direction: String(p.direction ?? 'left'), tone: String(p.tone ?? 'warm') }) },
} satisfies OpDef<'relight'>
