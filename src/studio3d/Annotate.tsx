import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { uploadFile } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { IconArrow, IconCheck, IconCircle, IconClose, IconType } from '../ui/icons'
import { COLORS, drawShapes, flatten, FONT_SIZES, hit, moveShape, STROKES, type Pt, type Shape, type Tool } from './annotateDraw'
import { IconCursor, IconEraser, IconPenLine, IconSquare } from './icons'
import type { StudioStage } from './stage'
import '../styles/studio3d.css'

const TOOLS: [Tool, string, typeof IconCursor][] = [
  ['select', 'select', IconCursor], ['draw', 'draw', IconPenLine], ['arrow', 'arrow', IconArrow], ['circle', 'circle', IconCircle],
  ['rectangle', 'rectangle', IconSquare], ['text', 'text', IconType], ['eraser', 'eraser', IconEraser],
]

type Stroke = keyof typeof STROKES

interface Props { stage: StudioStage; onDone: (url: string) => void; onExit: () => void }

export function Annotate({ stage, onDone, onExit }: Props) {
  const host = stage.renderer.domElement.closest('.cr-s3-stage') as HTMLElement
  const canvas = useRef<HTMLCanvasElement>(null)
  const [frame, setFrame] = useState<{ blob: Blob; url: string } | null>(null)
  const [size, setSize] = useState({ width: host.clientWidth, height: host.clientHeight })
  const [shapes, setShapes] = useState<Shape[]>([])
  const [past, setPast] = useState<Shape[][]>([])
  const [tool, setTool] = useState<Tool>('draw')
  const [color, setColor] = useState(COLORS[0])
  const [stroke, setStroke] = useState<Stroke>('medium')
  const [fontSize, setFontSize] = useState(24)
  const [note, setNote] = useState<{ at: Pt; text: string; id?: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const live = useRef<{ shape?: Shape; from?: Pt; moving?: number; before: Shape[] } | null>(null)
  const nextId = useRef(1)

  useEffect(() => {
    stage.renderer.domElement.toBlob((blob) => blob && setFrame({ blob, url: URL.createObjectURL(blob) }), 'image/png')
    const ro = new ResizeObserver(() => setSize({ width: host.clientWidth, height: host.clientHeight }))
    ro.observe(host)
    return () => ro.disconnect()
  }, [stage, host])
  useEffect(() => () => { if (frame) URL.revokeObjectURL(frame.url) }, [frame])

  const paint = (extra?: Shape) => {
    const c = canvas.current
    if (!c) return
    c.width = Math.round(size.width * devicePixelRatio)
    c.height = Math.round(size.height * devicePixelRatio)
    drawShapes(c.getContext('2d')!, extra ? [...shapes, extra] : shapes, devicePixelRatio)
  }
  useLayoutEffect(() => paint(), [shapes, size])

  const record = (next: Shape[], before = shapes) => {
    setPast([...past, before].slice(-50))
    setShapes(next)
  }
  const undo = () => {
    if (!past.length) return
    setShapes(past[past.length - 1])
    setPast(past.slice(0, -1))
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('textarea')) return
      e.stopImmediatePropagation()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo()
      else if (e.key === 'Escape') onExit()
      else return
      e.preventDefault()
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  })

  const at = (e: PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const noted = (): Shape[] => {
    if (!note) return shapes
    const text = note.text.trim()
    const rest = shapes.filter((s) => s.id !== note.id)
    if (text) return [...rest, { id: note.id ?? nextId.current++, kind: 'text', color, width: 1, points: [note.at], text, size: fontSize }]
    return note.id ? rest : shapes
  }
  const place = () => {
    const next = noted()
    if (next !== shapes) record(next)
    setNote(null)
  }
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const p = at(e)
    if (tool === 'text') {
      e.preventDefault()
      place()
      const existing = shapes.find((s) => s.kind === 'text' && hit(s, p, 2))
      setNote(existing ? { at: existing.points[0], text: existing.text ?? '', id: existing.id } : { at: p, text: '' })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool === 'select') {
      const target = [...shapes].reverse().find((s) => hit(s, p))
      live.current = target ? { moving: target.id, from: p, before: shapes } : null
      return
    }
    if (tool === 'eraser') {
      live.current = { before: shapes }
      setShapes(shapes.filter((s) => !hit(s, p)))
      return
    }
    live.current = { shape: { id: nextId.current++, kind: tool, color, width: STROKES[stroke], points: [p, p] }, before: shapes }
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const l = live.current
    if (!l) return
    const p = at(e)
    if (tool === 'eraser') return setShapes((list) => list.filter((s) => !hit(s, p)))
    if (l.moving !== undefined) {
      const { x, y } = l.from!
      l.from = p
      return setShapes((list) => list.map((s) => (s.id === l.moving ? moveShape(s, p.x - x, p.y - y) : s)))
    }
    const s = l.shape!
    s.points = s.kind === 'draw' ? [...s.points, p] : [s.points[0], p]
    paint(s)
  }
  const up = () => {
    const l = live.current
    live.current = null
    if (!l) return
    if (l.shape) {
      const b = l.shape.points
      if (Math.hypot(b[b.length - 1].x - b[0].x, b[b.length - 1].y - b[0].y) > 2 || b.length > 2) record([...shapes, l.shape])
      else paint()
    } else if (l.before !== shapes) record(shapes, l.before)
  }
  const confirm = async () => {
    const final = noted()
    place()
    if (!frame) return
    setBusy(true)
    setError('')
    try {
      onDone(await uploadFile(await flatten(frame.blob, size.width, size.height, final), 'annotation.png'))
    } catch {
      setError(t('studio3d.annot.failed'))
    } finally {
      setBusy(false)
    }
  }
  return createPortal(
    <div className="cr-s3-annot" data-tool={tool}>
      {frame && <img className="cr-s3-annot-frame" src={frame.url} alt="" />}
      <canvas ref={canvas} aria-label={t('studio3d.annot.canvas')} style={{ width: size.width, height: size.height }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      {note && (
        <textarea className="cr-s3-annot-text" autoFocus rows={1} value={note.text} aria-label={t('studio3d.annot.text')}
          style={{ left: note.at.x, top: note.at.y, color, fontSize }}
          onChange={(e) => setNote({ ...note, text: e.target.value })} onBlur={place}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setNote(null) }} />
      )}
      <div className="cr-s3-annot-ui" role="toolbar" aria-label={t('studio3d.annot.title')}>
        <div className="cr-s3-annot-bar">
          {tool === 'text'
            ? <select value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))}>{FONT_SIZES.map((s) => <option key={s} value={s}>{s}pt</option>)}</select>
            : (Object.keys(STROKES) as Stroke[]).map((s) => (
              <button
                key={s}
                className={`cr-s3-annot-stroke${s === stroke ? ' is-active' : ''}`}
                aria-label={t(`studio3d.annot.stroke.${s}`)}
                title={t(`studio3d.annot.stroke.${s}`)}
                onClick={() => setStroke(s)}
              >
                <span style={{ width: STROKES[s] + 2, height: STROKES[s] + 2 }} />
              </button>
            ))}
          <i />
          {COLORS.map((c) => <button key={c} className={`cr-s3-annot-color${c === color ? ' is-active' : ''}`} aria-label={c} style={{ background: c }} onClick={() => setColor(c)} />)}
        </div>
        <div className="cr-s3-annot-row">
          <div className="cr-s3-annot-bar"><button aria-label={t('studio3d.annot.exit')} title={t('studio3d.annot.exit')} onClick={onExit}><IconClose size={18} /></button></div>
          <div className="cr-s3-annot-bar">
            {TOOLS.map(([id, label, Icon]) => (
              <button
                key={id}
                className={tool === id ? 'is-active' : ''}
                title={t(`studio3d.annot.${label}`)}
                aria-label={t(`studio3d.annot.${label}`)}
                onClick={() => { place(); setTool(id) }}
              ><Icon size={18} /></button>
            ))}
          </div>
          <div className="cr-s3-annot-bar">
            <button className="cr-s3-annot-confirm" disabled={busy || !frame} onClick={() => void confirm()}><IconCheck size={16} />{t('studio3d.annot.confirm')}</button>
          </div>
        </div>
        {error && <div className="cr-s3-annot-error">{error}</div>}
      </div>
    </div>,
    host,
  )
}
