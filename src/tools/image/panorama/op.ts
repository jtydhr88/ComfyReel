import { editGraph, t2iGraph } from '../../../generation/workflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { panorama: { type: 'panorama' } }
}

export default {
  type: 'panorama',
  output: 'image',
  needs: null,
  readsPrompt: true,
  async build(_, inputs, extra) {
    const image = inputs.images[0]
    const same = image ? ' of the same location, style and lighting as the reference image' : ''
    const prompt = `A seamless 360 degree equirectangular panorama, 2:1, continuous horizon, no borders${same}. ${extra}`.trim()
    if (!image) return t2iGraph(prompt, [2048, 1024])
    const { graph, result, id } = await editGraph(image, prompt)
    graph.p1 = { class_type: 'EmptyLatentImage', inputs: { width: 2048, height: 1024, batch_size: 1 } }
    graph[id.sampler].inputs.latent_image = ['p1', 0]
    return { graph, result }
  },
  agent: { name: 'panorama', params: () => ({ type: 'panorama' }) },
} satisfies OpDef<'panorama'>
