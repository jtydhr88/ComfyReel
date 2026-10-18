import { annotated, loadNamed, type PromptGraph } from '../../../platform/comfy/api'
import { videoDims } from '../../../platform/media'
import { seed } from '../../../generation/workflows'
import { fitArea } from '../../../platform/snap'
import { keepOnlyBoxes, type Box } from '../videoOps'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { removeSubtitles: { type: 'removeSubtitles'; boxes?: Box[] } }
}

function toSourceSize(g: PromptGraph, create: string, width: number, height: number) {
  g.ss = { class_type: 'ImageScale', inputs: { image: g[create].inputs.images, upscale_method: 'lanczos', width, height, crop: 'disabled' } }
  g[create].inputs.images = ['ss', 0]
}

export default {
  type: 'removeSubtitles',
  output: 'video',
  needs: 'video',
  async build(op, inputs) {
    const video = inputs.videos[0]
    const [vw, vh] = await videoDims(video)
    const { graph: g, id } = await loadNamed('remove-subtitles-ltx23.api.json', 'video', 'seed', 'resize', 'latent', 'resizeHigh', 'create', 'frames', 'length', 'save')
    const [w, h] = fitArea(vw / vh, 960 * 544, 32)
    g[id.video].inputs.file = annotated(video)
    g[id.seed].inputs.noise_seed = seed()
    Object.assign(g[id.resize].inputs, { 'resize_type.width': w, 'resize_type.height': h })
    Object.assign(g[id.latent].inputs, { width: w, height: h })
    Object.assign(g[id.resizeHigh].inputs, { 'resize_type.width': w * 2, 'resize_type.height': h * 2 })
    toSourceSize(g, id.create, vw, vh)
    if (op.boxes) keepOnlyBoxes(g, id, op.boxes, vw, vh)
    return { graph: g, result: id.save }
  },
  agent: { name: 'remove_subtitles', params: () => ({ type: 'removeSubtitles' }) },
} satisfies OpDef<'removeSubtitles'>
