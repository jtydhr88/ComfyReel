import { describe, expect, it } from 'vitest'

import type { PromptGraph } from '../platform/comfy/api'
import { chainLoras, chainLorasOn, familyFrom, fitOf, stackLoras } from './loras'
import { loraBase, takesLoras } from './models'

describe('familyFrom', () => {
  it('reads the architecture the metadata names', () => {
    expect(familyFrom({ ss_base_model_version: 'qwen_image_2' }, 'x.safetensors')).toBe('qwen-image-2.1')
    expect(familyFrom({ ss_base_model_version: 'zimage' }, 'x.safetensors')).toBe('z-image')
    expect(familyFrom({ 'modelspec.architecture': 'Flux.2-klein-9b/lora' }, 'x.safetensors')).toBe('flux2-klein')
    expect(familyFrom({ ss_base_model_version: 'qwen_image' }, 'x.safetensors')).toBe('qwen-image')
    expect(familyFrom({ base_model: 'Comfy-Org/MiniMax-H3 minimax_h3_fl2va_bf16.safetensors' }, 'x.safetensors')).toBe('minimax-h3')
  })

  it('trusts the metadata over the file name', () => {
    expect(familyFrom({ ss_sd_model_name: 'v1-5-pruned.safetensors' }, 'z-image-style.safetensors')).toBe('other')
  })

  it('falls back to a name that spells out the model, else unknown', () => {
    expect(familyFrom({}, 'pixel_art_style_z_image_turbo.safetensors')).toBe('z-image')
    expect(familyFrom({}, 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors')).toBe('qwen-image')
    expect(familyFrom({}, 'qwen/qwen-studio-realism.safetensors')).toBe('qwen-image')
    expect(familyFrom({}, 'LTX2/ltx2.3-ic-video-upscale-general.safetensors')).toBe('ltx-2')
    expect(familyFrom({}, 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors')).toBe('wan')
    expect(familyFrom({}, 'wantianchi.safetensors')).toBeNull()
    expect(familyFrom({}, 'anime01.safetensors')).toBeNull()
  })

  it('tells the exact model from another version of it', () => {
    expect(fitOf('qwen-image-2.1', 'qwen-image-2.1')).toBe('model')
    expect(fitOf('qwen-image', 'qwen-image-2.1')).toBe('line')
    expect(fitOf('flux3-klein', 'flux2-klein')).toBe('line')
    expect(fitOf('z-image', 'qwen-image-2.1')).toBe('other')
    expect(fitOf(null, 'minimax-h3')).toBe('other')
    expect(fitOf('minimax-h3', 'minimax-h3')).toBe('model')
  })

  it('maps families to the built-in models that take them', () => {
    expect(loraBase('z-image')).toBe('z-image-turbo')
    expect(loraBase('qwen-image-2.1')).toBe('qwen-image-2.1')
    expect(loraBase('other')).toBeUndefined()
    expect(takesLoras('qwen-image-2.1')).toBe(true)
    expect(takesLoras('minimax-h3')).toBe(true)
    expect(takesLoras('ace-step')).toBe(false)
  })
})

const graph = (): PromptGraph => ({
  unet: { class_type: 'UNETLoader', inputs: { unet_name: 'm.safetensors' } },
  shift: { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['unet', 0], shift: 3 } },
  other: { class_type: 'CFGNorm', inputs: { model: ['unet', 0] } },
  ks: { class_type: 'KSampler', inputs: { model: ['shift', 0], seed: 1 } },
})

describe('chainLoras', () => {
  const loras = [{ name: 'a.safetensors', strength: 0.8 }, { name: 'b.safetensors', strength: 1 }]

  it('chains the LoRAs after the loader at the top of the sampler model chain', () => {
    const g = chainLoras(graph(), loras)
    expect(g.cr_lora0.inputs).toEqual({ model: ['unet', 0], lora_name: 'a.safetensors', strength_model: 0.8 })
    expect(g.cr_lora1.inputs.model).toEqual(['cr_lora0', 0])
    expect(g.shift.inputs.model).toEqual(['cr_lora1', 0])
    expect(g.other.inputs.model).toEqual(['cr_lora1', 0])
    expect(g.ks.inputs.model).toEqual(['shift', 0])
  })

  it('chains after the marked @unet node', () => {
    const g = chainLoras(graph(), loras.slice(0, 1), 'shift')
    expect(g.cr_lora0.inputs.model).toEqual(['shift', 0])
    expect(g.ks.inputs.model).toEqual(['cr_lora0', 0])
    expect(g.other.inputs.model).toEqual(['unet', 0])
  })

  it('leaves the graph alone without LoRAs or a model chain', () => {
    expect(chainLoras(graph(), [])).toEqual(graph())
    const plain = { save: { class_type: 'SaveImage', inputs: {} } }
    expect(chainLoras(plain, loras)).toEqual({ save: { class_type: 'SaveImage', inputs: {} } })
  })
})

describe('chainLorasOn', () => {
  it('chains after every loader of the model, each stage its own chain', () => {
    const g: PromptGraph = {
      hi: { class_type: 'UNETLoader', inputs: { unet_name: 'h3_high.safetensors' } },
      lo: { class_type: 'UNETLoader', inputs: { unet_name: 'h3_low.safetensors' } },
      other: { class_type: 'UNETLoader', inputs: { unet_name: 'upscaler.safetensors' } },
      a: { class_type: 'BasicGuider', inputs: { model: ['hi', 0] } },
      b: { class_type: 'BasicGuider', inputs: { model: ['lo', 0] } },
      c: { class_type: 'BasicGuider', inputs: { model: ['other', 0] } },
    }
    chainLorasOn(g, [{ name: 'x.safetensors', strength: 1 }], (f) => f.startsWith('h3_'))
    expect(g.a.inputs.model).toEqual(['cr_lora0', 0])
    expect(g.b.inputs.model).toEqual(['cr_lora1_0', 0])
    expect(g.cr_lora1_0.inputs.model).toEqual(['lo', 0])
    expect(g.c.inputs.model).toEqual(['other', 0])
  })
})

describe('stackLoras', () => {
  const style = { id: 'my:1', kind: 'style' as const, name: 's', prompt: '', lora: 'style.safetensors', strength: 0.6, base: 'z-image-turbo' }

  it('puts the style LoRA first, then the node LoRAs', () => {
    expect(stackLoras(style, [{ name: 'own.safetensors', strength: 1 }], 'z-image-turbo')).toEqual([
      { name: 'style.safetensors', strength: 0.6 }, { name: 'own.safetensors', strength: 1 },
    ])
  })

  it('drops the style LoRA on a model it was not made for', () => {
    expect(stackLoras(style, undefined, 'qwen-image-2.1')).toEqual([])
  })
})
