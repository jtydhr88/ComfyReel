import { annotated, loadNamed } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { upscale: { type: 'upscale'; factor: 2 | 4 | 6; image?: string } }
}

export default {
  type: 'upscale',
  output: 'image',
  needs: 'image',
  async build(op, inputs) {
    const { graph: g, id } = await loadNamed('upscale-ultrasharp-4x.api.json', 'image', 'upscale', 'save')
    g[id.image].inputs.image = annotated(op.image ?? inputs.images[0])
    if (op.factor !== 4) {
      g['5'] = { class_type: 'ImageScaleBy', inputs: { image: [id.upscale, 0], upscale_method: 'lanczos', scale_by: op.factor / 4 } }
      g[id.save].inputs.images = ['5', 0]
    }
    return { graph: g, result: id.save }
  },
  agent: { name: 'upscale', params: (p) => ({ type: 'upscale', factor: Number(p.factor) === 4 ? 4 : 2 }) },
} satisfies OpDef<'upscale'>
