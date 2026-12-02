import { useRef, useState } from 'react'

import { t } from '../platform/i18n'
import type { SpeedCurve } from './model'
import { SPEED_PRESETS, curveOf, ease } from './timeline'

const SIZE = 180
const PAD = 16
const PRESETS = Object.keys(SPEED_PRESETS) as Exclude<SpeedCurve['preset'], 'custom'>[]

const px = (v: number) => PAD + v * SIZE
const py = (v: number) => PAD + (1 - v) * SIZE
const r2 = (n: number) => Math.round(n * 100) / 100
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const text = (c: SpeedCurve) => [c.x1, c.y1, c.x2, c.y2].join(', ')

export function parseCurve(s: string): SpeedCurve | null {
  const n = s.split(',').map((v) => Number.parseFloat(v.trim()))
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) return null
  return { preset: 'custom', x1: clamp01(n[0]), y1: n[1], x2: clamp01(n[2]), y2: n[3] }
}

interface Props { curve: SpeedCurve | undefined; onChange: (c: SpeedCurve, transient?: boolean) => void; onClose: () => void }

export function CurveEditor({ curve, onChange, onClose }: Props) {
  const [value, setValue] = useState<SpeedCurve>(curve ?? curveOf('linear'))
  const [draft, setDraft] = useState<string | null>(null)
  const latest = useRef(value)
  const svg = useRef<SVGSVGElement>(null)
  const update = (next: SpeedCurve, transient = false) => {
    latest.current = next
    setValue(next)
    onChange(next, transient)
  }
  const drag = (handle: 1 | 2) => (e: React.PointerEvent) => {
    const el = e.currentTarget as SVGElement
    el.setPointerCapture(e.pointerId)
    let moved = false
    const move = (ev: PointerEvent) => {
      const r = svg.current!.getBoundingClientRect()
      const x = r2(clamp01((ev.clientX - r.left - PAD) / SIZE))
      const y = r2(1 - (ev.clientY - r.top - PAD) / SIZE)
      moved = true
      update({ ...latest.current, preset: 'custom', ...(handle === 1 ? { x1: x, y1: y } : { x2: x, y2: y }) }, true)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      if (moved) onChange(latest.current)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const submit = () => {
    const next = draft === null ? null : parseCurve(draft)
    if (next) update(next)
    setDraft(null)
  }
  const path = Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${px(i / 40)},${py(ease(value, i / 40))}`).join('')
  return (
    <div className="d3t-curve" onPointerDown={(e) => e.stopPropagation()}>
      <div className="d3t-curve-head">
        <span>{t('d3t.curveTitle')}</span>
        <button className="d3t-icon-btn" onClick={onClose} aria-label={t('d3t.close')}>×</button>
      </div>
      <div className="d3t-curve-presets">
        {PRESETS.map((p) => (
          <button key={p} className={value.preset === p ? 'is-on' : ''} onClick={() => update(curveOf(p))}>{t(`d3t.curve.${p}`)}</button>
        ))}
      </div>
      <svg ref={svg} width={SIZE + PAD * 2} height={SIZE + PAD * 2}>
        <rect x={PAD} y={PAD} width={SIZE} height={SIZE} className="d3t-curve-box" />
        {([[0, value.x1, value.y1], [1, value.x2, value.y2]] as const).map(([end, x, y], i) => (
          <g key={end}>
            <line x1={px(end)} y1={py(end)} x2={px(x)} y2={py(y)} className="d3t-curve-arm" />
            <line x1={px(end)} y1={py(end)} x2={px(x)} y2={py(y)} className="d3t-curve-hit" onPointerDown={drag(i ? 2 : 1)} />
          </g>
        ))}
        <path d={path} className="d3t-curve-line" />
        <circle cx={px(value.x1)} cy={py(value.y1)} r={6} className="d3t-curve-handle" onPointerDown={drag(1)} />
        <circle cx={px(value.x2)} cy={py(value.y2)} r={6} className="d3t-curve-handle" onPointerDown={drag(2)} />
      </svg>
      <input
        className="d3t-curve-values"
        value={draft ?? text(value)}
        aria-label={t('d3t.curveValues')}
        title={t('d3t.curveValues')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.stopPropagation()
            setDraft(null)
          }
        }}
      />
    </div>
  )
}
