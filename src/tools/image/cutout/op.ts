import { annotated, loadNamed } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { cutout: { type: 'cutout' } }
}

export default {
  type: 'cutout',
  output: 'image',
  needs: 'image',
  async build(_, inputs) {
    const { graph: g, id } = await loadNamed('cutout-birefnet.api.json', 'image', 'save')
    g[id.image].inputs.image = annotated(inputs.images[0])
    return { graph: g, result: id.save }
  },
  agent: { name: 'cutout', params: () => ({ type: 'cutout' }) },
} satisfies OpDef<'cutout'>
