import type { XYPosition } from '@xyflow/react'

import { BASE } from './layout'
import { useReel, type ReelNode } from './store'

export const GAP = 120
export const ROW = 60

function boxOf(n: ReelNode) {
  return { x: n.position.x, y: n.position.y, w: n.measured?.width ?? BASE, h: n.measured?.height ?? BASE }
}

export function freeSpot(at: XYPosition, w: number, h: number): XYPosition {
  const boxes = useReel.getState().nodes.map(boxOf)
  let { x, y } = at
  for (let i = 0; i < 100; i++) {
    const hit = boxes.find((b) => x < b.x + b.w + 20 && x + w + 20 > b.x && y < b.y + b.h + ROW && y + h + ROW > b.y)
    if (!hit) break
    y = hit.y + hit.h + ROW
  }
  return { x, y }
}

export function rightOf(source: ReelNode, w = BASE, h = BASE): XYPosition {
  const b = boxOf(source)
  return freeSpot({ x: b.x + b.w + GAP, y: b.y }, w, h)
}
