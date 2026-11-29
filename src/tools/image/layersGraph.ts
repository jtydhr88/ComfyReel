import { annotated, loadNamed } from '../../platform/comfy/api'
import type { Built } from '../../generation/ops'
import { seed } from '../../generation/workflows'
import { resolveCustom } from '../../generation/customWorkflows'

const CAPTION = 'An image with a foreground subject and a background.'

export async function layersGraph(image: string, count: number, extra: string): Promise<Built> {
  const custom = await resolveCustom('layers', { image: annotated(image), prompt: extra || CAPTION, layers: count })
  if (custom) return custom
  const { graph: g, id } = await loadNamed('layers-qwen-image-layered.api.json', 'image', 'scale', 'prompt', 'latent', 'sampler', 'save')
  g[id.image].inputs.image = annotated(image)
  g[id.scale].inputs.largest_size = 1024
  g[id.prompt].inputs.value = extra || CAPTION
  g[id.latent].inputs.layers = count
  g[id.sampler].inputs.seed = seed()
  return { graph: g, result: id.save }
}
