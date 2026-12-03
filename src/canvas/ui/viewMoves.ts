import type { ReactFlowInstance, XYPosition } from '@xyflow/react'

import { MIN_ZOOM } from '../layout'

const FOCUS_MARGIN = 160
const GLIDE_MS = 300

export function zoomToCard(rf: ReactFlowInstance, box: DOMRect, card: Element) {
  const r = card.getBoundingClientRect()
  const from = rf.screenToFlowPosition({ x: r.left, y: r.top })
  const to = rf.screenToFlowPosition({ x: r.right, y: r.bottom })
  const zoom = Math.max(MIN_ZOOM, Math.min((box.width - FOCUS_MARGIN) / (to.x - from.x), (box.height - FOCUS_MARGIN) / (to.y - from.y), 2))
  void rf.setViewport({ x: box.width / 2 - ((from.x + to.x) / 2) * zoom, y: box.height / 2 - ((from.y + to.y) / 2) * zoom, zoom }, { duration: GLIDE_MS })
}

export function glideTo(rf: ReactFlowInstance, box: DOMRect, at: XYPosition) {
  const zoom = rf.getZoom()
  void rf.setViewport({ x: box.width / 2 - at.x * zoom, y: box.height / 2 - at.y * zoom, zoom }, { duration: GLIDE_MS })
}

export function noneInView(rf: ReactFlowInstance, box: DOMRect) {
  const { x, y, zoom } = rf.getViewport()
  return rf.getIntersectingNodes({ x: -x / zoom, y: -y / zoom, width: box.width / zoom, height: box.height / zoom }).length === 0
}
