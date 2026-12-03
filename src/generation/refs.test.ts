import { beforeEach, describe, expect, it } from 'vitest'

import { node } from '../__tests__/graph'
import { useReel } from '../canvas/store'
import { admitLink, loops } from './refs'

const edge = (source: string, target: string) => ({ id: `e-${source}-${target}`, source, target })

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('loops', () => {
  it('refuses the reverse of a link and a link that closes a longer loop', () => {
    const [a, b, c] = [node('image', {}, 0), node('image', {}, 1), node('video', {}, 2)]
    useReel.setState({ nodes: [a, b, c], edges: [edge(a.id, b.id), edge(b.id, c.id)] })
    expect(loops(b.id, a.id)).toBe(true)
    expect(loops(c.id, a.id)).toBe(true)
    expect(admitLink(c.id, a.id)).toBe(false)
    expect(loops(a.id, c.id)).toBe(false)
  })

  it('lets a memo link back into the chain it is fed from, but not straight back', () => {
    const [a, b, memo] = [node('image', {}, 0), node('image', {}, 1), node('memo', {}, 2)]
    useReel.setState({ nodes: [a, b, memo], edges: [edge(a.id, b.id), edge(b.id, memo.id)] })
    expect(loops(memo.id, a.id)).toBe(false)
    expect(loops(memo.id, b.id)).toBe(true)
  })
})
