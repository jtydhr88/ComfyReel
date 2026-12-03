import { beforeEach, describe, expect, it } from 'vitest'

import { node } from '../__tests__/graph'
import { copyNodes, pasteAt } from './commands'
import { edgeId, useReel, type ReelNode } from './store'

const at = (id: string, x: number): ReelNode => ({ ...node('image', { name: id }), id, position: { x, y: 0 } })
const edge = (source: string, target: string) => ({ id: edgeId(source, target), source, target })

const pasted = () => {
  const { nodes, edges } = useReel.getState()
  const added = nodes.filter((n) => !['a', 'b', 'c'].includes(n.id))
  return { added, links: edges.filter((e) => added.some((n) => n.id === e.target)).map((e) => e.source) }
}

beforeEach(() => {
  useReel.setState({ nodes: [at('a', 0), at('b', 400), at('c', 800)], edges: [edge('a', 'b'), edge('b', 'c')] })
  copyNodes(useReel.getState().nodes.filter((n) => n.id !== 'a'))
})

describe('paste', () => {
  it('keeps only the links between the copied nodes', () => {
    pasteAt({ x: 0, y: 500 })
    const { added, links } = pasted()
    expect(added).toHaveLength(2)
    expect(links).toEqual([added[0].id])
  })

  it('keeps the links from upstream nodes when asked to', () => {
    pasteAt({ x: 0, y: 500 }, true)
    const { added, links } = pasted()
    expect(links.sort()).toEqual(['a', added[0].id].sort())
  })

  it('leaves out links from nodes that are gone', () => {
    useReel.setState({ nodes: useReel.getState().nodes.filter((n) => n.id !== 'a'), edges: [edge('b', 'c')] })
    pasteAt({ x: 0, y: 500 }, true)
    expect(pasted().links).toHaveLength(1)
  })

  it('pastes what was copied into another canvas, and what another tab copied later', () => {
    useReel.setState({ nodes: [], edges: [] })
    expect(pasteAt({ x: 0, y: 0 })).toBe(true)
    expect(useReel.getState().nodes.length).toBeGreaterThan(0)
    const other = { at: Date.now() + 1000, nodes: [node('image', { name: 'from another tab' })], edges: [] }
    localStorage.setItem('comfyreel.clipboard', JSON.stringify(other))
    useReel.setState({ nodes: [], edges: [] })
    pasteAt({ x: 0, y: 0 })
    expect(useReel.getState().nodes.map((n) => n.data.name)).toEqual([expect.stringContaining('from another tab')])
  })

  it('forgets a shared copy after three days', () => {
    localStorage.setItem('comfyreel.clipboard', JSON.stringify({ at: Date.now() - 4 * 86_400_000, nodes: [node('image', { name: 'old' })], edges: [] }))
    useReel.setState({ nodes: [], edges: [] })
    pasteAt({ x: 0, y: 0 })
    expect(useReel.getState().nodes.some((n) => n.data.name.startsWith('old'))).toBe(false)
  })
})
