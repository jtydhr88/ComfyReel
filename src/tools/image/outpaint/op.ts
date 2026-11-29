import { annotated, loadNamed } from '../../../platform/comfy/api'
import { imageDims } from '../../../platform/media'
import { ratioOf } from '../../../generation/models'
import { repeat, toResolution } from '../../../generation/ops'
import { seed } from '../../../generation/workflows'
import { resolveCustom } from '../../../generation/customWorkflows'
import type { OpDef } from '../../ops'

export interface Pads { left: number; top: number; right: number; bottom: number }

declare module '../../ops' {
  interface ToolOps { outpaint: { type: 'outpaint'; ratio?: string; pads?: Pads; aspect?: number; resolution?: string; count?: number } }
}

export const pixelPads = (pads: Pads, width: number): Pads => ({
  top: Math.round(pads.top * width), right: Math.round(pads.right * width), bottom: Math.round(pads.bottom * width), left: Math.round(pads.left * width),
})

export const grows = (p: Pads) => p.top + p.right + p.bottom + p.left > 0

function centerPads(w: number, h: number, target: number): Pads {
  const [tw, th] = w / h < target ? [Math.round(h * target), h] : [w, Math.round(w / target)]
  const padX = Math.max(0, tw - w)
  const padY = Math.max(0, th - h)
  return { left: Math.floor(padX / 2), right: Math.ceil(padX / 2), top: Math.floor(padY / 2), bottom: Math.ceil(padY / 2) }
}

export default {
  type: 'outpaint',
  output: 'image',
  needs: 'image',
  readsPrompt: true,
  async build(op, inputs, extra) {
    const image = inputs.images[0]
    const [w, h] = await imageDims(image)
    const pads = op.pads ?? centerPads(w, h, ratioOf(op.ratio ?? '16:9'))
    const count = op.count ?? 1
    const aspect = op.aspect ?? (w + pads.left + pads.right) / (h + pads.top + pads.bottom)
    const custom = await resolveCustom('outpaint', { image: annotated(image), pad: pads, prompt: extra, count }, count > 1 ? ['count'] : [])
    if (custom) {
      if (op.resolution) toResolution(custom.graph, custom.result, aspect, op.resolution)
      return custom
    }
    const { graph: g, id } = await loadNamed('outpaint-qwen-image-2.1.api.json', 'image', 'pad', 'blendPad', 'prompt', 'sampler', 'blend', 'save')
    g[id.image].inputs.image = annotated(image)
    for (const pad of [id.pad, id.blendPad]) Object.assign(g[pad].inputs, pads)
    g[id.prompt].inputs.string_b = extra
    g[id.sampler].inputs.seed = seed()
    repeat(g, id.sampler, count, id.blend, 'destination')
    if (op.resolution) toResolution(g, id.save, aspect, op.resolution)
    return { graph: g, result: id.save }
  },
  agent: { name: 'outpaint', params: (p) => ({ type: 'outpaint', ratio: String(p.ratio ?? '16:9') }) },
} satisfies OpDef<'outpaint'>
