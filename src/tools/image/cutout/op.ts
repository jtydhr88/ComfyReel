import { annotated, loadNamed } from '../../../platform/comfy/api'
import { customGraph } from '../../../generation/customWorkflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { cutout: { type: 'cutout' } }
}

export default {
  type: 'cutout',
  output: 'image',
  needs: 'image',
  async build(_, inputs) {
    const custom = await customGraph('cutout', { image: annotated(inputs.images[0]) })
    if (custom) return custom
    const { graph: g, id } = await loadNamed('cutout-birefnet.api.json', 'image', 'save')
    g[id.image].inputs.image = annotated(inputs.images[0])
    return { graph: g, result: id.save }
  },
  agent: { name: 'cutout', params: () => ({ type: 'cutout' }) },
} satisfies OpDef<'cutout'>
