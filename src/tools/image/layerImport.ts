import type { XYPosition } from '@xyflow/react'
import { create } from 'zustand'

import { relayout } from '../../canvas/board'
import { absolute, size } from '../../canvas/commands'
import { loadImage, uploadCanvas } from '../../platform/media'
import { currentOutput, useReel, withData, type ReelNode } from '../../canvas/store'

export const isLayered = (n: ReelNode) => n.type === 'image' && n.data.op?.type === 'layers' && n.data.outputs.length > 1 && !n.data.job

export const canImport = (n: ReelNode) => n.type === 'image' && !n.hidden && !n.data.job && !!currentOutput(n) && !isLayered(n)

export const useLayerDrop = create<{ target: string | null }>(() => ({ target: null }))

const pending = new Set<string>()

function dropTarget(source: ReelNode, at: XYPosition): ReelNode | null {
  const { nodes, edges } = useReel.getState()
  if (!canImport(source)) return null
  let best: ReelNode | null = null
  for (const n of nodes) {
    if (n.id === source.id || n.hidden || !isLayered(n) || edges.some((e) => e.source === source.id && e.target === n.id)) continue
    const p = absolute(n, nodes)
    const [w, h] = size(n)
    if (at.x >= p.x && at.x <= p.x + w && at.y >= p.y && at.y <= p.y + h && (!best || (n.zIndex ?? 0) >= (best.zIndex ?? 0))) best = n
  }
  return best
}

export function trackDrop(source: ReelNode, at: XYPosition | null) {
  const target = at ? dropTarget(source, at)?.id ?? null : null
  if (useLayerDrop.getState().target !== target) useLayerDrop.setState({ target })
}

export async function lock<T>(key: string, fn: () => Promise<T>): Promise<T | false> {
  if (pending.has(key)) return false
  pending.add(key)
  try {
    return await fn()
  } finally {
    pending.delete(key)
  }
}

export const importLayer = (sourceId: string, targetId: string) => lock(`in:${sourceId}`, async () => {
  const { nodes } = useReel.getState()
  const source = nodes.find((n) => n.id === sourceId)
  const target = nodes.find((n) => n.id === targetId)
  if (!source || !target || sourceId === targetId || !canImport(source) || !isLayered(target)) return false
  const [img, base] = await Promise.all([loadImage(currentOutput(source)!), loadImage(target.data.outputs[0])])
  const [iw, ih] = [base.naturalWidth, base.naturalHeight]
  const [[sw, sh], [tw, th]] = [size(source), size(target)]
  const [s, p] = [absolute(source, nodes), absolute(target, nodes)]
  const [kx, ky] = [iw / tw, ih / th]
  const [w, h] = [sw * kx, sh * ky]
  const c = document.createElement('canvas')
  c.width = iw
  c.height = ih
  c.getContext('2d')!.drawImage(img, (s.x + sw / 2 - p.x) * kx - w / 2, (s.y + sh / 2 - p.y) * ky - h / 2, w, h)
  const url = await uploadCanvas(c, 'layer.png')
  const now = useReel.getState()
  if (!now.nodes.some((n) => n.id === sourceId) || !now.nodes.some((n) => n.id === targetId && isLayered(n))) return false
  now.setGraph(
    now.nodes.filter((n) => n.id !== sourceId).map((n) => (n.id === targetId ? withData({ ...n, selected: true }, { outputs: [...n.data.outputs, url] }) : { ...n, selected: false })),
    now.edges.filter((e) => e.source !== sourceId && e.target !== sourceId),
  )
  if (source.parentId) relayout(source.parentId)
  return url
})
