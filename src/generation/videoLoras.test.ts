import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, expectWired, media, node } from '../__tests__/graph'
import type { PromptGraph } from '../platform/comfy/api'
import { buildGraph, inputKey } from './generate'
import { defaultSettings, type VideoSettings } from './settings'
import { useReel } from '../canvas/store'

const LORAS = [{ name: 'h3/style.safetensors', strength: 0.7 }, { name: 'h3/motion.safetensors', strength: 1 }]

const settings = (over: Partial<VideoSettings> = {}) => ({ ...defaultSettings('video'), ...over })
const image = (name: string, y = 0) => node('image', { name, outputs: [media(name, 1024, 768)] }, y)
const text = (value: string, y = 0) => node('text', { text: value }, y)

const byClass = (g: PromptGraph, cls: string) => Object.keys(g).filter((id) => g[id].class_type === cls)
const userLoras = (g: PromptGraph) => Object.keys(g).filter((id) => id.startsWith('cr_lora'))

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('video LoRAs', () => {
  it('chain after the H3 model in text to video, under the turbo LoRA', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings({ mode: 'text', loras: LORAS }) }), [text('rain')]))
    expectWired(built)
    const [unet] = byClass(built.graph, 'UNETLoader')
    expect(built.graph.cr_lora0.inputs).toEqual({ model: [unet, 0], lora_name: 'h3/style.safetensors', strength_model: 0.7 })
    expect(built.graph.cr_lora1.inputs.model).toEqual(['cr_lora0', 0])
    const fed = Object.entries(built.graph).filter(([id, n]) => !id.startsWith('cr_lora') && JSON.stringify(n.inputs).includes(`["${unet}",0]`))
    expect(fed).toEqual([])
    const turbo = byClass(built.graph, 'LoraLoaderModelOnly').find((id) => !id.startsWith('cr_lora'))!
    expect(built.graph[turbo].inputs.model).toEqual(['cr_lora1', 0])
  })

  it('chain after the reference model in reference modes', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings({ mode: 'imageRef', loras: LORAS.slice(0, 1) }) }), [image('a.png'), text('go', 1)]))
    expectWired(built)
    const [unet] = byClass(built.graph, 'UNETLoader')
    expect(String(built.graph[unet].inputs.unet_name)).toContain('ref2va')
    expect(built.graph.cr_lora0.inputs.model).toEqual([unet, 0])
  })

  it('leave graphs without LoRAs alone', async () => {
    const plain = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings({ mode: 'text' }) }), [text('rain')]))
    expect(userLoras(plain.graph)).toEqual([])
  })

  it('carry the source clip LoRAs into extend and its generation key', async () => {
    const source = node('video', { name: 'clip', model: 'minimax-h3', settings: settings({ loras: LORAS.slice(0, 1) }), outputs: [media('clip.mp4', 1280, 720, 6)] })
    const extend = node('video', { op: { type: 'extend', seconds: 5, join: false } }, 1)
    canvas(extend, [source])
    const built = await buildGraph(extend)
    expectWired(built)
    expect(built.graph.cr_lora0.inputs.lora_name).toBe('h3/style.safetensors')
    const before = inputKey(extend)
    useReel.getState().patch(source.id, { settings: settings({ loras: [{ name: 'h3/style.safetensors', strength: 0.4 }] }) })
    expect(inputKey(extend)).not.toBe(before)
  })
})
