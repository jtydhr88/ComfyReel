import { create } from 'zustand'

import { BASE } from '../../canvas/layout'
import type { SubjectLink } from '../../library/library'
import { freeSpot } from '../../canvas/placement'
import { currentOutput, edgeId, nodeById, useReel, type ReelNode } from '../../canvas/store'
import type { MediaKind } from '../../ui/files'
import { admitRef, type RefKind } from '../refs'

export const usePick = create<{ target: string | null }>(() => ({ target: null }))

let unsubscribe: (() => void) | null = null

const pickable = (n: ReelNode) => (n.type === 'text' ? !!n.data.text.trim() : (n.type === 'image' || n.type === 'video' || n.type === 'audio') && !!currentOutput(n))

export function selectOnly(id: string) {
  const { nodes, edges, setGraph } = useReel.getState()
  setGraph(nodes.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })), edges)
}

export function toggleRef(target: string, source: string) {
  const { nodes, edges, onEdgesChange, link } = useReel.getState()
  const id = edgeId(source, target)
  const kind = nodes.find((n) => n.id === source)?.type
  if (edges.some((e) => e.id === id)) onEdgesChange([{ type: 'remove', id }])
  else if (kind === 'text' || admitRef(nodes.find((n) => n.id === target)!, kind as RefKind)) link(source, target)
}

function toggleGroup(target: string, group: string) {
  const { nodes, edges, onEdgesChange, link } = useReel.getState()
  const members = nodes.filter((n) => n.parentId === group && n.type !== 'text' && pickable(n))
  const linked = members.filter((n) => edges.some((e) => e.id === edgeId(n.id, target)))
  if (members.length && linked.length === members.length) return onEdgesChange(linked.map((n) => ({ type: 'remove', id: edgeId(n.id, target) })))
  for (const n of members) if (!linked.includes(n) && admitRef(nodeById(target)!, n.type as RefKind)) link(n.id, target)
}

export function stopPick() {
  unsubscribe?.()
  unsubscribe = null
  usePick.setState({ target: null })
}

export function startPick(target: string) {
  stopPick()
  usePick.setState({ target })
  unsubscribe = useReel.subscribe((s) => {
    if (!s.nodes.some((n) => n.id === target)) return stopPick()
    const selected = s.nodes.filter((n) => n.selected)
    if (selected.length === 1 && selected[0].id === target) return
    const picked = selected.length === 1 ? selected[0] : null
    selectOnly(target)
    if (picked?.type === 'group') toggleGroup(target, picked.id)
    else if (picked && pickable(picked)) toggleRef(target, picked.id)
  })
}

export function addRef(target: ReelNode, src: string, kind: MediaKind, name: string, subject?: SubjectLink) {
  if (!admitRef(target, kind)) return
  const { addNode, link } = useReel.getState()
  const id = addNode(kind, freeSpot({ x: target.position.x - BASE - 120, y: target.position.y }, BASE, BASE), { outputs: [src], name, subject })
  link(id, target.id)
  selectOnly(target.id)
}
