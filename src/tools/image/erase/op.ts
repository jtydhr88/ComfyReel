import { annotated, loadNamed } from '../../../platform/comfy/api'
import { imageDims } from '../../../platform/media'
import { aspectOf, maskedEdit, toOutput, toResolution } from '../../../generation/ops'
import { fitArea } from '../../../platform/snap'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { erase: { type: 'erase'; mask: string; model?: 'qwen' | 'lama'; ratio?: string; resolution?: string; count?: number; target?: string } }
}

const erasePrompt = (target?: string) => target
  ? `The ${target} was erased from this photo, leaving a smeared, blurry patch. ` +
    'Fill that patch with only what was behind it: the background and nearby surfaces, with matching perspective, lighting and texture. ' +
    `The ${target} stays removed, so do not draw it again, and do not add any person, face, head, body part, object, animal or text there. ` +
    'Keep everything else exactly the same.'
  : 'This photo has a smeared, blurry patch where something was erased. ' +
    'Repair only that patch so it blends seamlessly into its surroundings as a natural continuation of the background and nearby surfaces, ' +
    'with matching perspective, lighting and texture. Do not add any person, face, head, body part, object, animal or text there. ' +
    'Keep everything else exactly the same.'

export default {
  type: 'erase',
  output: 'image',
  needs: 'image',
  async build(op, inputs) {
    const image = inputs.images[0]
    const [w, h] = await imageDims(image)
    const count = op.count ?? 1
    const lama = op.model === 'lama'
    if (lama && count < 2) {
      const { graph: g, id } = await loadNamed('erase-lama.api.json', 'image', 'mask', 'save')
      g[id.image].inputs.image = annotated(image)
      g[id.mask].inputs.image = annotated(op.mask)
      if (op.ratio) toOutput(g, id.save, fitArea(aspectOf(op.ratio, w, h), w * h, 16), false)
      return { graph: g, result: id.save }
    }
    const built = await maskedEdit(image, op.mask, [], lama ? count - 1 : count, erasePrompt(op.target))
    const { graph: g, result, id } = built
    g.l1 = { class_type: 'INPAINT_LoadInpaintModel', inputs: { model_name: 'big-lama.pt' } }
    g.l2 = { class_type: 'INPAINT_InpaintWithModel', inputs: { seed: 0, inpaint_model: ['l1', 0], image: [id.image, 0], mask: ['m2', 0] } }
    g[id.prompt].inputs['images.image_1'] = ['l2', 0]
    g.f1 = { class_type: 'GrowMask', inputs: { mask: ['m2', 0], expand: 8, tapered_corners: true } }
    g.f2 = { class_type: 'MaskToImage', inputs: { mask: ['f1', 0] } }
    g.f3 = { class_type: 'ImageBlur', inputs: { image: ['f2', 0], blur_radius: 12, sigma: 6 } }
    g.f4 = { class_type: 'ImageToMask', inputs: { image: ['f3', 0], channel: 'red' } }
    g.m5.inputs.mask = ['f4', 0]
    if (!lama) {
      if (op.resolution) toResolution(g, result, aspectOf(op.ratio, w, h), op.resolution)
      return built
    }
    g.l3 = { class_type: 'ImageBatch', inputs: { image1: ['l2', 0], image2: g[result].inputs.images } }
    g[result].inputs.images = ['l3', 0]
    if (op.ratio) toOutput(g, result, fitArea(aspectOf(op.ratio, w, h), w * h, 16), false)
    return built
  },
} satisfies OpDef<'erase'>
