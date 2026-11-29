import { annotated, loadNamed } from '../../../platform/comfy/api'
import { imageDims } from '../../../platform/media'
import { aspectOf, maskedEdit, toOutput, toResolution } from '../../../generation/ops'
import { fitArea } from '../../../platform/snap'
import { customGraph } from '../../../generation/customWorkflows'
import { rewire } from '../../../generation/customNeeds'
import { fillPrompt, toolPrompt } from '../../../generation/toolPrompts'
import { ERASE_PROMPT, ERASE_TARGET_PROMPT, ERASE_TRACES_PROMPT } from '../prompts'
import type { PromptGraph } from '../../../platform/comfy/api'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { erase: { type: 'erase'; mask: string; model?: 'qwen' | 'lama'; ratio?: string; resolution?: string; count?: number; target?: string; traces?: boolean } }
}

const erasePrompt = (target?: string, traces?: boolean) => (traces ? toolPrompt('eraseQwen.traces', ERASE_TRACES_PROMPT)
  : target ? fillPrompt(toolPrompt('eraseQwen.target', ERASE_TARGET_PROMPT), { 0: target }) : toolPrompt('eraseQwen', ERASE_PROMPT))

/** How much the redrawn picture must differ from the source (0-1, after a blur) to count as a trace of the erased thing. */
const TRACE_DIFF = 0.09
const NEAR_SIZE = 128

/**
 * Widens the area taken from the redrawn picture `redrawn` to what the model changed near the mask: the shadow or reflection of the
 * erased thing lies outside its mask. "Near" is the mask spread by about a sixth of the picture's long side: a blur of the mask
 * shrunk to `NEAR_SIZE`.
 */
function withTraces(g: PromptGraph, source: [string, number], redrawn: [string, number]) {
  // ImageBlend's difference is image1 - image2 cut at 0: one pass finds what got brighter (a shadow gone), the other what got darker
  const changed = (tag: string, image1: [string, number], image2: [string, number]) => Object.assign(g, {
    [`${tag}1`]: { class_type: 'ImageBlend', inputs: { image1, image2, blend_factor: 1, blend_mode: 'difference' } },
    [`${tag}2`]: { class_type: 'ImageBlur', inputs: { image: [`${tag}1`, 0], blur_radius: 8, sigma: 4 } },
    [`${tag}3`]: { class_type: 'ImageToMask', inputs: { image: [`${tag}2`, 0], channel: 'red' } },
    [`${tag}4`]: { class_type: 'ThresholdMask', inputs: { mask: [`${tag}3`, 0], value: TRACE_DIFF } },
  })
  changed('tb', redrawn, source)
  changed('td', source, redrawn)
  Object.assign(g, {
    t4: { class_type: 'MaskComposite', inputs: { destination: ['tb4', 0], source: ['td4', 0], x: 0, y: 0, operation: 'or' } },
    n1: { class_type: 'MaskToImage', inputs: { mask: ['m2', 0] } },
    n2: { class_type: 'ImageScaleToMaxDimension', inputs: { image: ['n1', 0], upscale_method: 'area', largest_size: NEAR_SIZE } },
    n3: { class_type: 'ImageBlur', inputs: { image: ['n2', 0], blur_radius: 31, sigma: 10 } },
    n4: { class_type: 'ImageScale', inputs: { image: ['n3', 0], upscale_method: 'bilinear', width: ['m3', 0], height: ['m3', 1], crop: 'disabled' } },
    n5: { class_type: 'ImageToMask', inputs: { image: ['n4', 0], channel: 'red' } },
    n6: { class_type: 'ThresholdMask', inputs: { mask: ['n5', 0], value: 0.02 } },
    t5: { class_type: 'MaskComposite', inputs: { destination: ['t4', 0], source: ['n6', 0], x: 0, y: 0, operation: 'and' } },
    t6: { class_type: 'MaskComposite', inputs: { destination: ['t5', 0], source: ['m2', 0], x: 0, y: 0, operation: 'or' } },
  })
  g.f1.inputs.mask = ['t6', 0]
}

export default {
  type: 'erase',
  output: 'image',
  needs: 'image',
  async build(op, inputs) {
    const image = inputs.images[0]
    const [w, h] = await imageDims(image)
    const count = op.count ?? 1
    const lama = op.model === 'lama'
    const custom = count < 2 ? await customGraph('erase', { image: annotated(image), mask: annotated(op.mask) }) : null
    if (custom) return custom
    if (lama && count < 2) {
      const { graph: g, id } = await loadNamed('erase-lama.api.json', 'image', 'mask', 'save')
      g[id.image].inputs.image = annotated(image)
      g[id.mask].inputs.image = annotated(op.mask)
      if (op.ratio) toOutput(g, id.save, fitArea(aspectOf(op.ratio, w, h), w * h, 16), false)
      return { graph: g, result: id.save }
    }
    const built = await maskedEdit(image, op.mask, [], lama ? count - 1 : count, erasePrompt(op.target, op.traces), 'eraseQwen')
    const { graph: g, result } = built
    g.l1 = { class_type: 'INPAINT_LoadInpaintModel', inputs: { model_name: 'big-lama.pt' } }
    g.l2 = { class_type: 'INPAINT_InpaintWithModel', inputs: { seed: 0, inpaint_model: ['l1', 0], image: [built.image!, 0], mask: ['m2', 0] } }
    rewire(g, built.inner, built.image!, ['l2', 0])
    g.f1 = { class_type: 'GrowMask', inputs: { mask: ['m2', 0], expand: 8, tapered_corners: true } }
    g.f2 = { class_type: 'MaskToImage', inputs: { mask: ['f1', 0] } }
    g.f3 = { class_type: 'ImageBlur', inputs: { image: ['f2', 0], blur_radius: 12, sigma: 6 } }
    g.f4 = { class_type: 'ImageToMask', inputs: { image: ['f3', 0], channel: 'red' } }
    g.m9.inputs.destination = ['f4', 0]
    if (op.traces && count < 2) withTraces(g, [built.image!, 0], g.m5.inputs.source as [string, number])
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
