import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, expectWired, media, node } from '../../__tests__/graph'
import { chainDef } from '../../generation/chains'
import { useReel } from '../../canvas/store'
import { splitLayers } from './layerSplit'

const SOURCE = media('poster.png', 4, 2)
const px = (...alphas: number[]) => new Uint8ClampedArray(alphas.flatMap((a) => [50, 60, 70, a]))
const state = vi.hoisted(() => ({ layers: [] as Uint8ClampedArray[], crops: [] as number[][] }))

vi.mock('./layerPixels', () => ({
  readPictures: async (srcs: string[]) => ({
    pictures: srcs.map((s, i) => ({ data: s.includes('poster') ? new Uint8ClampedArray(Array.from({ length: 4 }, () => [50, 60, 70, 255]).flat()) : state.layers[i], w: 4, h: 1 })),
    natural: srcs.map(() => [8, 2]),
  }),
  uploadMask: async () => media('mask.png'),
  uploadCrop: async (_: unknown, box: number[]) => { state.crops.push(box); return { src: media(`crop${state.crops.length}.png`), aspect: 2 } },
}))

const plan = { source: SOURCE, count: 3, extra: '', base: 'poster' }
const files = (n: number) => Array.from({ length: n }, (_, i) => media(`raw${i}.png`))

beforeEach(() => {
  useReel.setState({ nodes: [], edges: [] })
  state.crops = []
})

describe('layer split', () => {
  it('erases only the kept layers from the source for the background', async () => {
    state.layers = [px(255, 255, 255, 255), px(255, 0, 0, 0)]
    const { chain } = splitLayers(plan)
    const def = chainDef(chain!.kind)!
    expectWired(await def.step(node('image'), chain!, 0, []))
    const erase = await def.step(node('image'), chain!, 1, [files(2)])
    expectWired(erase)
    expect(JSON.stringify(erase.graph)).toContain('mask.png')
  })

  it('says so when no layer is usable', async () => {
    state.layers = [px(255, 255, 255, 255), px(0, 0, 0, 0)]
    const { chain } = splitLayers(plan)
    await expect(chainDef(chain!.kind)!.step(node('image'), chain!, 1, [files(2)])).rejects.toThrow('p2.layers.nothingKept')
  })

  it('turns the job node into the background and groups it with one node per kept layer', async () => {
    state.layers = [px(255, 255, 255, 255), px(0, 255, 0, 0), px(0, 0, 0, 255)]
    const source = node('image', { name: 'poster', outputs: [SOURCE] })
    const target = canvas(node('image', { op: { type: 'layers', count: 3 }, outputs: [media('bg.png')] }, 1), [source])
    const { chain } = splitLayers(plan)
    await chainDef(chain!.kind)!.finish!(target.id, chain!, [files(3), [media('bg.png')]])
    const { nodes, edges } = useReel.getState()
    const bg = nodes.find((n) => n.id === target.id)!
    expect(bg.data.op).toBeUndefined()
    expect(bg.data.outputs).toEqual([media('bg.png')])
    const group = nodes.find((n) => n.type === 'group')!
    expect(group.selected).toBe(true)
    const members = nodes.filter((n) => n.parentId === group.id)
    expect(members.map((n) => n.data.outputs[0])).toEqual([media('bg.png'), media('crop1.png'), media('crop2.png')])
    expect(state.crops).toEqual([[1, 0, 1, 0], [3, 0, 3, 0]])
    expect(edges.filter((e) => e.source === source.id)).toHaveLength(3)
  })
})
