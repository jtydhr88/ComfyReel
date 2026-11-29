import { beforeEach, describe, expect, it, vi } from 'vitest'

const asked = vi.hoisted(() => [] as { prompt: string; images: string[] }[])
vi.mock('../platform/llm', async (load) => ({
  ...(await load<typeof import('../platform/llm')>()),
  ask: async (prompt: string, _system: string, images: string[] = []) => { asked.push({ prompt, images }); return 'warm strings, slow, seaside' },
}))

import { canvas, media, node } from '../__tests__/graph'
import { useReel } from '../canvas/store'
import { buildGraph, gatherInputs, missingInput } from './generate'
import { sheetNote, sheetTimes, withPictureMood } from './linkMedia'
import { admitLink } from './refs'

beforeEach(() => { useReel.setState({ nodes: [], edges: [] }); asked.length = 0 })

const pair = (source: ReturnType<typeof node>, target: ReturnType<typeof node>) => {
  useReel.setState({ nodes: [source, target], edges: [] })
  return admitLink(source.id, target.id)
}

describe('links', () => {
  it('feeds a reference note into the prompt like a text node', () => {
    const memo = node('memo', { text: 'dusk light, wet street' })
    const target = canvas(node('image', { prompt: 'a cyclist' }), [memo])
    expect(gatherInputs(target).prompt).toBe('dusk light, wet street\na cyclist')
    expect(missingInput(canvas(node('image'), [memo]))).toBeNull()
  })

  it('takes a picture as the 3D director panorama, one at a time', () => {
    const picture = node('image', { outputs: [media('p.png', 2048, 1024)] })
    const director = node('director3d')
    expect(pair(picture, director)).toBe(true)
    useReel.setState({ edges: [{ id: 'e', source: picture.id, target: director.id }] })
    const second = node('image', { outputs: [media('q.png')] }, 1)
    useReel.setState({ nodes: [...useReel.getState().nodes, second] })
    expect(admitLink(second.id, director.id)).toBe(false)
  })

  it('lets a text node read a clip', () => {
    expect(pair(node('video', { outputs: [media('v.mp4')] }), node('text'))).toBe(true)
  })

  it('switches a voice node to music when a picture is linked', () => {
    const target = node('audio', { model: 'kokoro' })
    expect(pair(node('image', { outputs: [media('p.png')] }), target)).toBe(true)
    expect(useReel.getState().nodes.find((n) => n.id === target.id)!.data.model).toBe('ace-step')
  })

  it('scores a picture: music needs no prompt and the picture becomes tags', async () => {
    const target = canvas(node('audio', { model: 'ace-step' }), [node('image', { outputs: [media('p.png')] })])
    expect(missingInput(target)).toBeNull()
    const built = await buildGraph(target)
    expect(Object.values(built.graph).find((n) => n.class_type === 'TextEncodeAceStepAudio')?.inputs.tags).toBe('warm strings, slow, seaside')
    expect(asked[0].images).toEqual([media('p.png')])
  })

  it('keeps the typed prompt in front of the picture tags', async () => {
    expect(await withPictureMood('lo-fi', ['a.png'])).toBe('lo-fi, warm strings, slow, seaside')
    expect(await withPictureMood('lo-fi', [])).toBe('lo-fi')
  })

  it('samples frames across the clip', () => {
    expect(sheetTimes(8)).toEqual([1, 3, 5, 7])
    expect(sheetNote(2)).toContain('Image 2')
  })
})
