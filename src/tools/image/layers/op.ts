import { annotated, loadNamed } from '../../../platform/comfy/api'
import type { Built } from '../../../generation/ops'
import { seed } from '../../../generation/workflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { layers: { type: 'layers'; count: number } }
}

export async function layersGraph(image: string, count: number, extra: string): Promise<Built> {
  const { graph: g, id } = await loadNamed('layers-qwen-image-layered.api.json', 'image', 'scale', 'prompt', 'latent', 'sampler', 'save')
  g[id.image].inputs.image = annotated(image)
  g[id.scale].inputs.largest_size = 1024
  g[id.prompt].inputs.value = extra || 'An image with a foreground subject and a background.'
  g[id.latent].inputs.layers = count
  g[id.sampler].inputs.seed = seed()
  return { graph: g, result: id.save }
}

export default {
  type: 'layers',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  build: (op, inputs, extra) => layersGraph(inputs.images[0], op.count, extra),
  agent: { name: 'layers', params: (p) => ({ type: 'layers', count: Math.min(4, Math.max(2, Number(p.count) || 2)) }) },
} satisfies OpDef<'layers'>
