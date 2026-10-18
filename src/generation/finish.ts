import type { ImageSettings } from './settings'
import type { Built } from './ops'
import { withCutout } from './workflows'

export async function finishImage({ graph: g, result }: Built, { resolution, background }: ImageSettings): Promise<Built> {
  if (resolution === '4K') {
    Object.assign(g, {
      u1: { class_type: 'UpscaleModelLoader', inputs: { model_name: '4x-UltraSharp.pth' } },
      u2: { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['u1', 0], image: g[result].inputs.images } },
      u3: { class_type: 'ImageScaleBy', inputs: { image: ['u2', 0], upscale_method: 'lanczos', scale_by: 0.5 } },
    })
    g[result].inputs.images = ['u3', 0]
  }
  if (background === 'transparent') await withCutout(g, result)
  return { graph: g, result }
}
