import { t } from '../platform/i18n'
import { dragClip } from './clipEdit'
import type { Composition, MotionClip } from './model'

const EDGE_PX = 6

interface Props {
  composition: Composition
  trackId: string
  clip: MotionClip
  pps: number
  style: React.CSSProperties
  commit: (next: Composition, transient?: boolean) => void
  openMenu: (x: number, y: number) => void
}

export function TrackClip({ composition: c, trackId, clip: m, pps, style, commit, openMenu }: Props) {
  const down = (e: React.PointerEvent) => {
    e.stopPropagation()
    if (m.locked) return
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const r = el.getBoundingClientRect()
    const x0 = e.clientX
    const mode = x0 - r.left <= EDGE_PX ? 'start' : r.right - x0 <= EDGE_PX ? 'end' : 'move'
    let moved = false
    let delta = 0
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return
      moved = true
      delta = (ev.clientX - x0) / pps
      commit(dragClip(c, trackId, m.id, mode, delta), true)
    }
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      if (moved) commit(dragClip(c, trackId, m.id, mode, delta))
      else openMenu(ev.clientX, ev.clientY)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  return (
    <div className={`d3t-clip${m.reverse ? ' is-reversed' : ''}${m.locked ? ' is-locked' : ''}${m.loop === false ? '' : ' is-loop'}`} title={t('d3m.clip.drag')} style={style}
      onPointerDown={down} onClick={m.locked ? (e) => openMenu(e.clientX, e.clientY) : undefined}
      onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY) }}>
      <span className="d3t-clip-edge is-start" />
      {t(`d3t.motion.${m.motion}`)}{m.speed && m.speed !== 1 ? ` ×${m.speed}` : ''}
      <span className="d3t-clip-edge is-end" />
    </div>
  )
}
