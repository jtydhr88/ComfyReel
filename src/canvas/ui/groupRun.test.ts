import { describe, expect, it } from 'vitest'

import { media, node } from '../../__tests__/graph'
import { layersOf, regenerates, runModeOf } from './groupRun'

const group = (scriptRef: string) => node('group', { scriptRef })

describe('regenerates', () => {
  it('reads Run group for a new batch group', () => {
    const mode = runModeOf(group('s-1:shots@abc'))
    expect(mode).toBe('shots')
    expect(regenerates(mode, [node('image'), node('image')])).toBe(false)
  })

  it('reads Regenerate once a member has a result', () => {
    expect(regenerates('videos', [node('video'), node('video', { outputs: [media('a.mp4')] })])).toBe(true)
  })

  it('keeps Run group for a plain group with results', () => {
    expect(regenerates('run', [node('image', { outputs: [media('a.png')] })])).toBe(false)
  })
})

const edge = (source: string, target: string) => ({ id: `e-${source}-${target}`, source, target })

describe('layersOf', () => {
  it('runs a member only after the members that feed it', () => {
    const [a, b, c, d] = [node('image', {}, 0), node('image', {}, 1), node('video', {}, 2), node('audio', {}, 3)]
    const layers = layersOf([c, a, d, b], [edge(a.id, b.id), edge(b.id, c.id), edge(a.id, c.id)])
    expect(layers.map((l) => l.map((n) => n.id))).toEqual([[a.id, d.id], [b.id], [c.id]])
  })

  it('ignores links that come from outside the group', () => {
    const [a, b] = [node('image', {}, 0), node('video', {}, 1)]
    expect(layersOf([a, b], [edge('outside', a.id), edge('outside', b.id)])).toEqual([[a, b]])
  })
})
