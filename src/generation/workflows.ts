import { annotated, loadNamed, type PromptGraph } from '../platform/comfy/api'

export const seed = () => Math.floor(Math.random() * 2 ** 31)

export async function editGraph(image: string, prompt: string, refs: string[] = [], size?: [number, number], batch = 1) {
  const { graph: g, id } = await loadNamed('edit-qwen-image-2.1.api.json', 'image', 'prompt', 'sampler', 'decode', 'save')
  g[id.image].inputs.image = annotated(image)
  g[id.prompt].inputs.prompt = prompt
  g[id.sampler].inputs.seed = seed()
  refs.forEach((src, i) => {
    g[`r${i}`] = { class_type: 'LoadImage', inputs: { image: annotated(src) } }
    g[id.prompt].inputs[`images.image_${i + 2}`] = [`r${i}`, 0]
  })
  if (size) {
    g.l1 = { class_type: 'EmptyLatentImage', inputs: { width: size[0], height: size[1], batch_size: batch } }
    g[id.sampler].inputs.latent_image = ['l1', 0]
  }
  return { graph: g, result: id.save, id }
}

export async function t2iGraph(prompt: string, [width, height]: [number, number], batch = 1) {
  const { graph: g, id } = await loadNamed('qwen-image-2.1-t2i.api.json', 'latent', 'prompt', 'sampler', 'save')
  g[id.prompt].inputs.prompt = prompt
  Object.assign(g[id.latent].inputs, { width, height, batch_size: batch })
  g[id.sampler].inputs.seed = seed()
  return { graph: g, result: id.save, id }
}

export async function i2vGraph(first: string, last: string | null, prompt: string, [width, height]: [number, number], seconds: number, turbo = false) {
  const { graph: g, id } = await loadNamed('i2v-minimax-h3.api.json', 'image', 'prompt', 'seconds', 'seed', 'turbo', 'guider', 'vae', 'audioVae', 'video', 'save')
  Object.assign(g[id.prompt].inputs, { prompt, width, height })
  g[id.seconds].inputs.value = seconds
  g[id.seed].inputs.noise_seed = seed()
  g[id.turbo].inputs.value = turbo
  g[id.image].inputs.image = annotated(first)
  if (last) {
    g.last = { class_type: 'LoadImage', inputs: { image: annotated(last) } }
    g[id.prompt].inputs.last_frame = ['last', 0]
  }
  return { graph: g, result: id.save, id }
}

export type I2V = Awaited<ReturnType<typeof i2vGraph>>

export async function withCutout(g: PromptGraph, save: string) {
  const { graph: cut, id } = await loadNamed('cutout-birefnet.api.json', 'image', 'save')
  for (const [key, node] of Object.entries(cut)) {
    if (key === id.image || key === id.save) continue
    for (const [name, value] of Object.entries(node.inputs)) if (Array.isArray(value) && value[0] === id.image) node.inputs[name] = g[save].inputs.images
    g[key] = node
  }
  g[save].inputs.images = cut[id.save].inputs.images
}
