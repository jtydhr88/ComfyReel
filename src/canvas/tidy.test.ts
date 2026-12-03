import { beforeEach, describe, expect, it } from 'vitest'

import { node } from '../__tests__/graph'
import { useReel, type ReelNode } from './store'
import { tidy, tidyWorkflow } from './tidy'

const edge = (a: ReelNode, b: ReelNode) => ({ id: `e-${a.id}-${b.id}`, source: a.id, target: b.id })
const at = (n: ReelNode, x: number, y: number) => ({ ...n, position: { x, y }, measured: { width: 400, height: 300 } })
const pos = (id: string) => useReel.getState().nodes.find((n) => n.id === id)!.position

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('tidy', () => {
  it('lays out each workflow as its own block, side by side in reading order', () => {
    const [a, b, c, d] = [at(node('image', {}, 0), 0, 0), at(node('video', {}, 1), 50, 900), at(node('image', {}, 2), 3000, 2000), at(node('video', {}, 3), 10, 3000)]
    useReel.setState({ nodes: [a, b, c, d], edges: [edge(a, b), edge(c, d)] })
    expect(tidy()).toBe(true)
    expect(pos(a.id)).toEqual({ x: 0, y: 0 })
    expect(pos(b.id)).toEqual({ x: 560, y: 0 })
    expect(pos(c.id).x).toBe(560 + 400 + 240)
    expect(pos(d.id)).toEqual({ x: pos(c.id).x + 560, y: 0 })
  })

  it('wraps blocks onto a new row past the row width', () => {
    const list = [0, 1, 2, 3].map((i) => at(node('image', {}, i), i * 3000, 0))
    useReel.setState({ nodes: list, edges: [] })
    tidy()
    expect(list.map((n) => pos(n.id).y)).toEqual([0, 0, 0, 0])
    const wide = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(node('image', {}, i), i * 10, 0))
    useReel.setState({ nodes: wide, edges: [] })
    tidy()
    expect(pos(wide[4].id).y).toBe(0)
    expect(pos(wide[5].id)).toEqual({ x: 0, y: 300 + 240 })
  })
})

describe('tidy one workflow', () => {
  it('moves only the workflow of the node and refuses a node without links', () => {
    const [a, b, c] = [at(node('image', {}, 0), 0, 0), at(node('video', {}, 1), 0, 500), at(node('image', {}, 2), 5000, 5000)]
    useReel.setState({ nodes: [a, b, c], edges: [edge(a, b)] })
    expect(tidyWorkflow(c.id)).toBeNull()
    expect(tidyWorkflow(b.id)).toEqual({ ids: [a.id, b.id], changed: true })
    expect(pos(b.id)).toEqual({ x: 560, y: 0 })
    expect(pos(c.id)).toEqual({ x: 5000, y: 5000 })
    expect(tidyWorkflow(a.id)).toEqual({ ids: [a.id, b.id], changed: false })
  })
})
