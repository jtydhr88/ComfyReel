import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { nodeById, useReel } from '../canvas/store'
import { buildGraph, gatherInputs } from '../generation/generate'
import { admitLink } from '../generation/refs'
import { lookNodesOf, nodeDirection, nodeStyle, placeLook } from '../generation/styleNode'
import { builtinPalette } from './direction'
import { clearOwn, patchOwn, pinToCanvas } from './ui/owner'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const look = (settings: object, y = 0) => node('style', { settings } as never, y)

describe('look nodes wired into generation nodes', () => {
  it('feed the prompt of every node they are wired into', () => {
    const shared = look({ style: 'noir', palette: builtinPalette('ember') })
    const a = canvas(node('image', { prompt: 'a detective at a desk' }), [shared])
    useReel.setState({ nodes: [...useReel.getState().nodes, node('video', { prompt: 'he walks out' }, 400)] })
    const b = useReel.getState().nodes.at(-1)!
    useReel.getState().link(shared.id, b.id)
    for (const id of [a.id, b.id]) {
      const prompt = gatherInputs(nodeById(id)!).prompt
      expect(prompt).toMatch(/\nStyle: film noir/)
      expect(prompt).toMatch(/Colour palette: black #120708/)
    }
  })

  it('uses the panel pick over the wired one and shows where each value comes from', () => {
    const shared = look({ style: 'noir', composition: 'thirds' })
    const image = canvas(node('image', { prompt: 'a fox', settings: { ratio: '1:1', quality: 'standard', resolution: '1K', count: 1, direction: { style: 'watercolor' } } }), [shared])
    const merged = nodeDirection(nodeById(image.id)!)
    expect(merged.direction).toEqual({ style: 'watercolor', composition: 'thirds' })
    expect(merged.from).toEqual({ composition: shared.id })
    expect(nodeStyle(nodeById(image.id)!)?.id).toBe('watercolor')
    expect(gatherInputs(nodeById(image.id)!).prompt).toMatch(/^a fox\nStyle: delicate watercolour.*\nComposition: rule-of-thirds/s)
  })

  it('leaves tool nodes and text nodes alone', () => {
    const shared = look({ style: 'noir' })
    const text = canvas(node('text', { text: 'hello' }), [shared])
    expect(gatherInputs(nodeById(text.id)!).prompt).not.toMatch(/Style:/)
  })

  it('accepts several looks into image, video and script nodes only', () => {
    const one = look({ style: 'noir' })
    const two = look({ palette: builtinPalette('glacier') }, 300)
    const image = canvas(node('image'), [one])
    useReel.setState({ nodes: [...useReel.getState().nodes, two, node('audio', {}, 600)] })
    const audio = useReel.getState().nodes.at(-1)!
    expect(admitLink(two.id, image.id)).toBe(true)
    expect(admitLink(one.id, audio.id)).toBe(false)
    expect(admitLink(image.id, one.id)).toBe(false)
  })
})

describe('panel actions', () => {
  it('sets, clears and pins a pick to the canvas as a new wired look', () => {
    const image = canvas(node('image', { prompt: 'a fox' }))
    patchOwn(image.id, { composition: 'diagonal', style: 'noir' })
    expect(nodeDirection(nodeById(image.id)!).direction).toEqual({ composition: 'diagonal', style: 'noir' })
    const id = pinToCanvas(image.id, 'composition')!
    expect(nodeById(id)).toMatchObject({ type: 'style', data: { settings: { composition: 'diagonal' } } })
    expect(lookNodesOf(image.id).map((n) => n.id)).toEqual([id])
    const merged = nodeDirection(nodeById(image.id)!)
    expect(merged.direction).toEqual({ composition: 'diagonal', style: 'noir' })
    expect(merged.from).toEqual({ composition: id })
    clearOwn(image.id, 'style')
    expect(nodeById(image.id)!.data.settings).not.toHaveProperty('direction.style')
    expect(pinToCanvas(image.id, 'style')).toBeNull()
  })

  it('stacks new looks beside the target and edits look nodes in place', () => {
    const image = canvas(node('image'))
    const a = placeLook({ lighting: 'blue-hour' }, { x: 0, y: 0 }, nodeById(image.id))
    const b = placeLook({ composition: 'thirds' }, { x: 0, y: 0 }, nodeById(image.id))
    expect(nodeById(b)!.position.y).toBeGreaterThan(nodeById(a)!.position.y)
    patchOwn(a, { palette: builtinPalette('candy') })
    expect(nodeById(a)!.data.settings).toMatchObject({ lighting: 'blue-hour', palette: { id: 'candy' } })
  })
})

describe('video graphs', () => {
  it('fix the noise seed when the node has one and add the rhythm', async () => {
    const shared = look({ rhythm: 'one-take' })
    const video = canvas(node('video', { prompt: 'a street', settings: { ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, duration: 5, mode: 'text', seed: 4242 } }), [shared])
    const { graph } = await buildGraph(nodeById(video.id)!)
    const seeds = Object.values(graph).filter((n) => typeof n.inputs.noise_seed === 'number').map((n) => n.inputs.noise_seed)
    expect(seeds.length).toBeGreaterThan(0)
    expect(new Set(seeds)).toEqual(new Set([4242]))
    expect(JSON.stringify(graph)).toContain('Editing: one take: one continuous 5-second shot with no cuts')
  })
})
