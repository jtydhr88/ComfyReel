import { annotated, loadNamed } from '../../../platform/comfy/api'
import { customGraph } from '../../../generation/customWorkflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { vectorize: { type: 'vectorize' } }
}

export default {
  type: 'vectorize',
  output: 'image',
  needs: 'image',
  async build(_, inputs) {
    const custom = await customGraph('vectorize', { image: annotated(inputs.images[0]) })
    if (custom) return custom
    const { graph: g, id } = await loadNamed('vectorize-unlimited-svg.api.json', 'image', 'svg', 'save')
    g[id.image].inputs.image = annotated(inputs.images[0])
    return { graph: g, result: id.save }
  },
  agent: { name: 'vectorize', params: () => ({ type: 'vectorize' }) },
} satisfies OpDef<'vectorize'>
