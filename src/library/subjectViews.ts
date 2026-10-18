import { queuePrompt, waitForFiles } from '../platform/comfy/queue'
import { editGraph, seed } from '../generation/workflows'

const VIEWS = [
  'Turn the camera to the left side of the subject: show the same subject in left profile view, same appearance, outfit, proportions and plain background.',
  'Turn the camera to the right side of the subject: show the same subject in right profile view, same appearance, outfit, proportions and plain background.',
  'Turn the camera behind the subject: show the same subject from the back, same appearance, outfit, proportions and plain background.',
]

export async function completeViews(image: string): Promise<string[]> {
  const { graph: g, result, id } = await editGraph(image, '')
  const [encode, sample, decode] = [g[id.prompt], g[id.sampler], g[id.decode]]
  for (const key of [id.prompt, id.sampler, id.decode]) delete g[key]
  VIEWS.forEach((prompt, i) => {
    const [p, s, d] = [`${id.prompt}v${i}`, `${id.sampler}v${i}`, `${id.decode}v${i}`]
    g[p] = { ...encode, inputs: { ...encode.inputs, prompt, resolution: 1024 } }
    g[s] = { ...sample, inputs: { ...sample.inputs, seed: seed(), positive: [p, 0], negative: [p, 1], latent_image: [p, 2] } }
    g[d] = { ...decode, inputs: { ...decode.inputs, samples: [s, 0] } }
  })
  g.b1 = { class_type: 'ImageBatch', inputs: { image1: [`${id.decode}v0`, 0], image2: [`${id.decode}v1`, 0] } }
  g.b2 = { class_type: 'ImageBatch', inputs: { image1: ['b1', 0], image2: [`${id.decode}v2`, 0] } }
  g[result].inputs = { filename_prefix: 'comfyreel/views', images: ['b2', 0] }
  return waitForFiles(await queuePrompt(g), result)
}
