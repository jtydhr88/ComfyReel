import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../../platform/i18n'
import { imageDims } from '../../../platform/media'
import { IconClose } from '../../../ui/icons'

export interface Box { x: number; y: number; w: number; h: number }

const RATIOS = ['original', '1:1', '4:3', '3:4', '16:9', '9:16', 'free'] as const
type Ratio = (typeof RATIOS)[number]
type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
const GRIPS: Grip[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const MIN_PX = 32
const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 }
const INSET: Box = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }

interface Props {
  src: string
  onApply: (box: Box, focus: boolean) => void
  onClose: () => void
  focusable?: boolean
  whole?: boolean
  /** The size the result will really have, when it is not simply the box in pixels. */
  pixels?: (box: Box) => [number, number]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function CropEditor({ src, onApply, onClose, focusable = true, whole = false, pixels }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ grip: Grip; x: number; y: number; box: Box } | null>(null)
  const [dims, setDims] = useState<[number, number] | null>(null)
  const [ratio, setRatio] = useState<Ratio>(whole ? 'original' : 'free')
  const [box, setBox] = useState<Box>(whole ? WHOLE : INSET)

  useEffect(() => { void imageDims(src).then(setDims) }, [src])

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const local = (e: PointerEvent) => {
    const r = frame.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }
  }

  const shape = (r: Ratio): number | null => {
    if (r === 'free' || !dims) return null
    if (r === 'original') return 1
    const [w, h] = r.split(':').map(Number)
    return (w / h) * (dims[1] / dims[0])
  }

  const pickRatio = (r: Ratio) => {
    setRatio(r)
    const k = shape(r)
    if (!k) return
    const [w, h] = k >= 1 ? [1, 1 / k] : [k, 1]
    setBox({ x: (1 - w) / 2, y: (1 - h) / 2, w, h })
  }

  const down = (grip: Grip) => (e: PointerEvent) => {
    e.stopPropagation()
    frame.current!.setPointerCapture(e.pointerId)
    drag.current = { grip, ...local(e), box }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const p = local(e)
    const b = d.box
    if (d.grip === 'move') return setBox({ ...b, x: clamp(b.x + p.x - d.x, 0, 1 - b.w), y: clamp(b.y + p.y - d.y, 0, 1 - b.h) })
    const corner = d.grip.length === 2
    const k = corner ? shape(ratio) : null
    if (!corner && ratio !== 'free') setRatio('free')
    const r = frame.current!.getBoundingClientRect()
    const [west, north] = [d.grip.includes('w'), d.grip.includes('n')]
    const [wide, tall] = [west || d.grip.includes('e'), north || d.grip.includes('s')]
    const ax = west ? b.x + b.w : b.x
    const ay = north ? b.y + b.h : b.y
    const maxW = west ? ax : 1 - ax
    const maxH = north ? ay : 1 - ay
    let w = wide ? clamp(west ? ax - p.x : p.x - ax, Math.min(MIN_PX / r.width, maxW), maxW) : b.w
    let h = tall ? clamp(north ? ay - p.y : p.y - ay, Math.min(MIN_PX / r.height, maxH), maxH) : b.h
    if (k) {
      h = w / k
      if (h > maxH) [w, h] = [maxH * k, maxH]
    }
    setBox({ x: west ? ax - w : b.x, y: north ? ay - h : b.y, w, h })
  }
  const up = () => { drag.current = null }

  const px = dims ? (pixels?.(box) ?? [Math.round(box.w * dims[0]), Math.round(box.h * dims[1])]).join(' × ') : ''

  return createPortal(
    <div className="cr-dialog-mask cr-mask-editor">
      <div className="cr-mask-stage">
        {dims && (
          <div ref={frame} className="cr-mask-frame cr-crop" style={{ aspectRatio: `${dims[0]} / ${dims[1]}` }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <img src={src} draggable={false} />
            <div className="cr-crop-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} onPointerDown={down('move')}>
              {GRIPS.map((g) => <i key={g} className={`cr-crop-grip is-${g}`} onPointerDown={down(g)} />)}
            </div>
          </div>
        )}
      </div>
      <div className="cr-mask-bar">
        <div className="cr-side-tabs">
          {RATIOS.map((r) => <button key={r} className={r === ratio ? 'is-active' : ''} onClick={() => pickRatio(r)}>{r.includes(':') ? r : t(`crop.${r}`)}</button>)}
        </div>
        <span className="cr-mask-hint">{px}</span>
        <span className="cr-gen-fill" />
        {focusable && <button className="cr-chip" onClick={() => onApply(box, true)}>{t('crop.focus')}</button>}
        <button className="cr-nt-apply cr-mask-apply" onClick={() => onApply(box, false)}>{t('crop.apply')}</button>
        <button className="cr-lightbox-close cr-mask-close" onClick={onClose}><IconClose size={20} /></button>
      </div>
    </div>,
    document.body,
  )
}
