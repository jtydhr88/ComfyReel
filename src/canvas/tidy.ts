import type { Edge, FitViewOptions, XYPosition } from '@xyflow/react'
import { create } from 'zustand'

import { outliers, useOutlierCheck } from './clusters'
import { size } from './commands'
import { MIN_ZOOM } from './layout'
import { useReel, type ReelNode } from './store'

const COL_GAP = 160
const ROW_GAP = 80
const BLOCK_GAP = 240
const ROW_WIDTH = 3200

type Link = [string, string]

interface Block { pos: Map<string, XYPosition>; w: number; h: number }

export const useTidy = create<{ before: Map<string, XYPosition> | null }>(() => ({ before: null }))

function linksOf(nodes: ReelNode[], edges: Edge[]): Link[] {
  const owner = (id: string) => nodes.find((n) => n.id === id)?.parentId ?? id
  return edges.map((e): Link => [owner(e.source), owner(e.target)]).filter(([a, b]) => a !== b)
}

const corner = (list: ReelNode[]) => ({ x: Math.min(...list.map((n) => n.position.x)), y: Math.min(...list.map((n) => n.position.y)) })

const reading = (a: XYPosition, b: XYPosition) => (Math.abs(a.y - b.y) > 1 ? a.y - b.y : a.x - b.x)

export function workflows(top: ReelNode[], links: Link[]): ReelNode[][] {
  const root = new Map(top.map((n) => [n.id, n.id]))
  const find = (id: string): string => (root.get(id) === id ? id : find(root.get(id)!))
  for (const [a, b] of links) if (root.has(a) && root.has(b)) root.set(find(a), find(b))
  const groups = new Map<string, ReelNode[]>()
  for (const n of top) groups.set(find(n.id), [...(groups.get(find(n.id)) ?? []), n])
  return [...groups.values()].sort((a, b) => reading(corner(a), corner(b)))
}

export function layered(block: ReelNode[], links: Link[]): Block {
  const ids = new Set(block.map((n) => n.id))
  const inside = links.filter(([a, b]) => ids.has(a) && ids.has(b))
  const depth = new Map(block.map((n) => [n.id, 0]))
  for (let i = 0; i < block.length; i++) {
    let changed = false
    for (const [a, b] of inside) {
      const d = depth.get(a)! + 1
      if (d > depth.get(b)! && d < block.length) { depth.set(b, d); changed = true }
    }
    if (!changed) break
  }
  const cols = new Map<number, ReelNode[]>()
  for (const n of block) cols.set(depth.get(n.id)!, [...(cols.get(depth.get(n.id)!) ?? []), n])
  const pos = new Map<string, XYPosition>()
  let x = 0
  let h = 0
  for (const d of [...cols.keys()].sort((a, b) => a - b)) {
    const col = cols.get(d)!.sort((a, b) => reading(a.position, b.position))
    let y = 0
    for (const n of col) {
      pos.set(n.id, { x, y })
      y += size(n)[1] + ROW_GAP
    }
    h = Math.max(h, y - ROW_GAP)
    x += Math.max(...col.map((n) => size(n)[0])) + COL_GAP
  }
  return { pos, w: x - COL_GAP, h }
}

function apply(placed: Map<string, XYPosition>, remember: boolean): boolean {
  const { nodes, edges, setGraph } = useReel.getState()
  const moved = nodes.filter((n) => placed.has(n.id))
  if (moved.every((n) => n.position.x === placed.get(n.id)!.x && n.position.y === placed.get(n.id)!.y)) return false
  if (remember) useTidy.setState({ before: new Map(moved.map((n) => [n.id, n.position])) })
  setGraph(nodes.map((n) => (placed.has(n.id) ? { ...n, position: placed.get(n.id)! } : n)), edges)
  return true
}

export function tidy(): boolean {
  const { nodes, edges } = useReel.getState()
  const top = nodes.filter((n) => !n.parentId)
  if (!top.length) return false
  const links = linksOf(nodes, edges)
  const origin = corner(top)
  const placed = new Map<string, XYPosition>()
  let x = origin.x
  let y = origin.y
  let row = 0
  for (const block of workflows(top, links)) {
    const { pos, w, h } = layered(block, links)
    if (x > origin.x && x + w > origin.x + ROW_WIDTH) { y += row + BLOCK_GAP; x = origin.x; row = 0 }
    for (const [id, p] of pos) placed.set(id, { x: x + p.x, y: y + p.y })
    x += w + BLOCK_GAP
    row = Math.max(row, h)
  }
  return apply(placed, true)
}

export function tidyWorkflow(id: string): { ids: string[]; changed: boolean } | null {
  const { nodes, edges } = useReel.getState()
  const own = nodes.find((n) => n.id === id)?.parentId ?? id
  const links = linksOf(nodes, edges)
  const block = workflows(nodes.filter((n) => !n.parentId), links).find((list) => list.some((n) => n.id === own))
  if (!block || block.length < 2) return null
  const { pos } = layered(block, links)
  const origin = corner(block)
  const placed = new Map([...pos].map(([k, p]) => [k, { x: origin.x + p.x, y: origin.y + p.y }]))
  return { ids: block.map((n) => n.id), changed: apply(placed, false) }
}

export function revertTidy() {
  const { before } = useTidy.getState()
  const { nodes, edges, setGraph } = useReel.getState()
  if (before) setGraph(nodes.map((n) => (before.has(n.id) ? { ...n, position: before.get(n.id)! } : n)), edges)
  useTidy.setState({ before: null })
}

export function fitMain(fitView: (options: FitViewOptions) => unknown) {
  const { nodes } = useReel.getState()
  const far = new Set(outliers(nodes, MIN_ZOOM).map((n) => n.id))
  void fitView({ duration: 300, padding: 0.15, nodes: far.size ? nodes.filter((n) => !n.parentId && !far.has(n.id)).map((n) => ({ id: n.id })) : undefined })
  if (far.size) useOutlierCheck.setState((s) => ({ round: s.round + 1 }))
}

export function tidyCanvas(fitView: (options: FitViewOptions) => unknown): boolean {
  if (!tidy()) return false
  setTimeout(() => fitMain(fitView), 50)
  return true
}
