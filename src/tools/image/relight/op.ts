import { imageDims } from '../../../platform/media'
import { toOutput } from '../../../generation/ops'
import { editBase } from '../../../generation/base'
import { rewire } from '../../../generation/customNeeds'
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
    const built = await editBase({ image, prompt: relightPrompt(op, extra), refs: op.ref ? [op.ref] : [], tool: 'relight' })
    const { graph: g } = built
    toOutput(g, built.result, await imageDims(image), false)
    if (!op.ref) return built
    g.rl1 = { class_type: 'ImageScale', inputs: { image: [built.refs[0], 0], upscale_method: 'area', width: 12, height: 12, crop: 'center' } }
    g.rl2 = { class_type: 'ImageScale', inputs: { image: ['rl1', 0], upscale_method: 'bilinear', width: 512, height: 512, crop: 'disabled' } }
    rewire(g, built.inner, built.refs[0], ['rl2', 0])
    return built
  },
  agent: { name: 'relight', params: (p) => ({ type: 'relight', direction: String(p.direction ?? 'left'), tone: String(p.tone ?? 'warm') }) },
} satisfies OpDef<'relight'>
