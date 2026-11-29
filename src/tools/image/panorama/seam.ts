import type { PromptGraph } from '../../../platform/comfy/api'

export const SEAM_BAND = 256
const SEAM_FEATHER = 96
const SEAM_DENOISE = 0.8

type Link = [string, number]

function roll(g: PromptGraph, prefix: string, image: unknown, width: number, height: number): Link {
  const half = width / 2
  g[`${prefix}a`] = { class_type: 'ImageCrop', inputs: { image, width: half, height, x: half, y: 0 } }
  g[`${prefix}b`] = { class_type: 'ImageCrop', inputs: { image, width: half, height, x: 0, y: 0 } }
  g[`${prefix}c`] = {
    class_type: 'ImageStitch',
    inputs: { image1: [`${prefix}a`, 0], image2: [`${prefix}b`, 0], direction: 'right', match_image_size: false, spacing_width: 0, spacing_color: 'white' },
  }
  return [`${prefix}c`, 0]
}

export function withSeamFix(g: PromptGraph, sampler: string, save: string, [width, height]: [number, number]): void {
  const s = g[sampler].inputs
  const vae = g[(g[save].inputs.images as Link)[0]].inputs.vae
  const rolled = roll(g, 'sr', g[save].inputs.images, width, height)
  Object.assign(g, {
    sm1: { class_type: 'SolidMask', inputs: { value: 0, width, height } },
    sm2: { class_type: 'SolidMask', inputs: { value: 1, width: SEAM_BAND, height } },
    sm3: { class_type: 'FeatherMask', inputs: { mask: ['sm2', 0], left: SEAM_FEATHER, top: 0, right: SEAM_FEATHER, bottom: 0 } },
    sm4: { class_type: 'MaskComposite', inputs: { destination: ['sm1', 0], source: ['sm3', 0], x: (width - SEAM_BAND) / 2, y: 0, operation: 'add' } },
    se1: { class_type: 'VAEEncode', inputs: { pixels: rolled, vae } },
    se2: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['se1', 0], mask: ['sm4', 0] } },
    se3: { class_type: 'KSampler', inputs: { ...s, latent_image: ['se2', 0], seed: Number(s.seed) + 1, denoise: SEAM_DENOISE } },
    se4: { class_type: 'VAEDecode', inputs: { samples: ['se3', 0], vae } },
    se5: { class_type: 'ImageCompositeMasked', inputs: { destination: rolled, source: ['se4', 0], x: 0, y: 0, resize_source: false, mask: ['sm4', 0] } },
  })
  g[save].inputs.images = roll(g, 'su', ['se5', 0], width, height)
}
