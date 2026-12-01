import { annotated, loadNamed } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { trace: { type: 'trace' } }
}

export default {
  type: 'trace',
  output: 'image',
  needs: 'image',
  async build(_, inputs) {
    const { graph: g, id } = await loadNamed('vectorize-vtracer.api.json', 'image', 'save')
    g[id.image].inputs.image = annotated(inputs.images[0])
    return { graph: g, result: id.save }
  },
  agent: { name: 'trace', params: () => ({ type: 'trace' }) },
} satisfies OpDef<'trace'>
