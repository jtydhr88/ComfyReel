import { run } from '../generation/jobs'
import { BASE, sizeFor } from './layout'
import { ratioOf, type MediaKind } from '../generation/models'
import { defaultSettings } from '../generation/settings'
import type { Op } from '../tools/ops'
import { GAP, rightOf, ROW } from './placement'
import { nodeById, useReel, type NodePatch, type ReelNode } from './store'
import type { Picked } from '../ui/files'
import { admitRef } from '../generation/refs'

function expectedSize(source: ReelNode, kind: MediaKind, aspect?: number): [number, number] {
  if (kind === 'audio') return [BASE, BASE]
  const [pw, ph] = sizeFor(ratioOf(defaultSettings(kind).ratio))
  const [w, h] = sizeFor(aspect ?? (source.type === kind ? source.data.aspect : undefined) ?? 1)
  return [Math.max(pw, w), Math.max(ph, h)]
}

export function derive(source: ReelNode, kind: MediaKind, data: NodePatch, start = true): string {
  const { addNode, link } = useReel.getState()
  const id = addNode(kind, rightOf(source, ...expectedSize(source, kind, data.aspect)), data)
  link(source.id, id)
  if (start) void run(id)
  return id
}

export function deriveOp(source: ReelNode, op: Op, name: string, kind: MediaKind = 'image', start = true): string {
  return derive(source, kind, { op, name }, start)
}

export function linkUpstream(target: ReelNode, picked: Picked[]): boolean {
  const { addNode, link, setGraph } = useReel.getState()
  let row = 0
  for (const { url, kind, name } of picked) {
    if (!admitRef(nodeById(target.id)!, kind)) continue
    const id = addNode(kind, { x: target.position.x - BASE - GAP, y: target.position.y + row++ * (BASE + ROW) }, { outputs: [url], name })
    link(id, target.id)
  }
  if (!row) return false
  const { nodes, edges } = useReel.getState()
  setGraph(nodes.map((n) => ({ ...n, selected: n.id === target.id })), edges)
  return true
}
