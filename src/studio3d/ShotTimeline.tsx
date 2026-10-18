import { useEffect, useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { Popover } from '../ui/Popover'
import { IconCamera, IconPause, IconPlay } from './icons'
import type { StudioStage } from './stage'
import { useStudio } from './state'

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
const TICK_PX = 60

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function ShotTimeline({ stage }: { stage: StudioStage | null }) {
  const spec = useStudio((s) => s.spec)
  const time = useStudio((s) => s.time)
  const playing = useStudio((s) => s.playing)
  const mode = useStudio((s) => s.mode)
  const selected = useStudio((s) => s.selected)
  const set = useStudio((s) => s.set)
  const [rate, setRate] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [rateOpen, setRateOpen] = useState(false)
  const [width, setWidth] = useState(800)
  const rateRef = useRef<HTMLButtonElement>(null)
  const track = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = track.current!
    const observer = new ResizeObserver(() => setWidth(el.clientWidth - 32))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const duration = spec?.duration ?? 0
  const span = width * zoom
  const px = (s: number) => (duration ? (s / duration) * span : 0)
  const step = STEPS.find((s) => px(s) >= TICK_PX) ?? STEPS[STEPS.length - 1]
  const ticks = duration ? Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step) : []
  const scrub = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect()
    const s = Math.max(0, Math.min(duration, ((clientX - rect.left + track.current!.scrollLeft) / span) * duration))
    stage?.seek(s)
    set({ time: s, playing: false })
  }
  const keys = selected ? [...(spec?.animations.find((a) => a.target === selected)?.keyframes ?? []), ...(spec?.cameras.find((c) => c.id === selected)?.keyframes ?? [])] : []
  return (
    <div className="cr-s3-timeline">
      <div className="cr-s3-transport">
        <button className="cr-s3-play" title={t(playing ? 'studio3d.pause' : 'studio3d.play')} disabled={!duration} onClick={() => set({ playing: !playing })}>
          {playing ? <IconPause /> : <IconPlay />}
        </button>
        <button ref={rateRef} className="cr-s3-rate" onClick={() => setRateOpen(!rateOpen)}>{rate}x</button>
        <Popover anchor={rateRef.current} open={rateOpen} onClose={() => setRateOpen(false)} className="cr-zoom-menu">
          {RATES.map((r) => <button key={r} className={r === rate ? 'is-active' : ''} onClick={() => { setRate(r); if (stage) stage.rate = r; setRateOpen(false) }}>{r}x</button>)}
        </Popover>
        <span className="cr-s3-clock">{clock(time)} / {clock(duration)}</span>
        <input className="cr-s3-zoom" type="range" min={1} max={4} step={0.1} value={zoom} title={t('studio3d.zoom')} onChange={(e) => setZoom(Number(e.target.value))} />
      </div>
      <div className="cr-s3-track" ref={track}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e.clientX) }}
        onPointerMove={(e) => { if (e.buttons) scrub(e.clientX) }}>
        <div className="cr-s3-ruler" style={{ width: span }}>
          {ticks.map((s) => <span key={s} style={{ left: px(s) }}>{step < 1 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`}</span>)}
          {keys.map((k, i) => <i key={i} className="cr-s3-key" style={{ left: px(k.t) }} />)}
        </div>
        {mode === 'animation' && spec && (
          <div className="cr-s3-shots" style={{ width: span }}>
            {spec.shots.map((s, i) => (
              <div key={i} className="cr-s3-shot" style={{ left: px(s.start), width: px(s.end - s.start) }} title={`${s.start}-${s.end}`}>
                <IconCamera size={14} />
                <span>{spec.cameras.find((c) => c.id === s.camera)?.name ?? s.camera}<small>{clock(s.start)} – {clock(s.end)}</small></span>
              </div>
            ))}
          </div>
        )}
        <div className="cr-s3-head-line" style={{ left: px(time) }}><span>{time.toFixed(1)}s</span></div>
      </div>
    </div>
  )
}
