import { canvasBlob } from '../platform/media'

export type Tool = 'select' | 'draw' | 'arrow' | 'circle' | 'rectangle' | 'text' | 'eraser'
export type Pt = { x: number; y: number }
export interface Shape { id: number; kind: Exclude<Tool, 'select' | 'eraser'>; color: string; width: number; points: Pt[]; text?: string; size?: number }

export const COLORS = ['#ff1212', '#ffcc00', '#00ea88', '#0a5bfd', '#ffffff', '#808080', '#000000']
export const STROKES = { small: 2, medium: 4, large: 6 }
export const FONT_SIZES = [12, 16, 20, 24, 32, 48, 64, 96]

function bounds(s: Shape, g?: CanvasRenderingContext2D) {
  if (s.kind === 'text') {
    const size = s.size ?? 24
    const lines = (s.text ?? '').split('\n')
    const width = g ? Math.max(...lines.map((l) => g.measureText(l).width)) : Math.max(...lines.map((l) => l.length)) * size * 0.6
    return { x: s.points[0].x, y: s.points[0].y, w: width, h: lines.length * size * 1.25 }
  }
  const xs = s.points.map((p) => p.x)
  const ys = s.points.map((p) => p.y)
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

export function hit(s: Shape, p: Pt, pad = 8): boolean {
  if (s.kind === 'draw' || s.kind === 'arrow') {
    return s.points.some((a, i) => {
      const b = s.points[i + 1] ?? a
      const dx = b.x - a.x
      const dy = b.y - a.y
      const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
      return Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k) <= pad + s.width
    })
  }
  const b = bounds(s)
  return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad
}

export const moveShape = (s: Shape, dx: number, dy: number): Shape => ({ ...s, points: s.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) })

export function drawShapes(g: CanvasRenderingContext2D, shapes: Shape[], k: number) {
  g.save()
  g.scale(k, k)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const s of shapes) {
    g.strokeStyle = s.color
    g.fillStyle = s.color
    g.lineWidth = s.width
    const a = s.points[0]
    const b = s.points[s.points.length - 1]
    g.beginPath()
    if (s.kind === 'text') {
      g.font = `500 ${s.size}px sans-serif`
      g.textBaseline = 'top'
      ;(s.text ?? '').split('\n').forEach((line, i) => g.fillText(line, a.x, a.y + i * s.size! * 1.25))
    } else if (s.kind === 'rectangle') {
      g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
    } else if (s.kind === 'circle') {
      g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2)
      g.stroke()
    } else if (s.kind === 'draw') {
      s.points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)))
      g.stroke()
    } else {
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      const head = Math.max(10, s.width * 3.5)
      g.moveTo(a.x, a.y)
      g.lineTo(b.x, b.y)
      g.stroke()
      g.beginPath()
      g.moveTo(b.x, b.y)
      g.lineTo(b.x - head * Math.cos(angle - 0.45), b.y - head * Math.sin(angle - 0.45))
      g.lineTo(b.x - head * Math.cos(angle + 0.45), b.y - head * Math.sin(angle + 0.45))
      g.closePath()
      g.fill()
    }
  }
  g.restore()
}

export async function flatten(frame: Blob, width: number, height: number, shapes: Shape[], ratio = 2): Promise<Blob> {
  const img = await createImageBitmap(frame)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(width * ratio))
  c.height = Math.max(1, Math.round(height * ratio))
  const g = c.getContext('2d')!
  const k = Math.min(width / img.width, height / img.height)
  g.drawImage(img, ((width - img.width * k) / 2) * ratio, ((height - img.height * k) / 2) * ratio, img.width * k * ratio, img.height * k * ratio)
  img.close()
  drawShapes(g, shapes, ratio)
  return canvasBlob(c)
}
