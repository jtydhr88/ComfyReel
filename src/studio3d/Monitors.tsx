import { useEffect, useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { IconLocate } from '../ui/icons'
import { IconCamera, IconEnter } from './icons'
import { shotAt } from './spec'
import type { StudioStage } from './stage'
import { useStudio } from './state'

const THUMB_H = 96
const REFRESH_MS = 300

function Tile({ stage, id, name }: { stage: StudioStage | null; id: string; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useStudio((s) => s.view)
  const selected = useStudio((s) => s.selected)
  const live = useStudio((s) => s.playing && !!s.spec && shotAt(s.spec, s.time) === id)
  const aspect = useStudio((s) => s.settings.aspect)
  const set = useStudio((s) => s.set)
  useEffect(() => {
    if (!stage) return
    const draw = () => {
      const c = canvas.current
      if (!c || !stage.built) return
      const [a, b] = aspect.split(':').map(Number)
      c.width = Math.round(THUMB_H * devicePixelRatio * (a / b))
      c.height = Math.round(THUMB_H * devicePixelRatio)
      c.getContext('2d')!.drawImage(stage.renderCamera(id, c.width, c.height), 0, 0)
    }
    draw()
    const timer = setInterval(draw, REFRESH_MS)
    return () => clearInterval(timer)
  }, [stage, id, aspect])
  const inside = view === id
  const enter = () => set({ view: inside ? null : id, mode: 'compose' })
  return (
    <div className={`cr-s3-monitor${selected === id ? ' is-selected' : ''}${live ? ' is-live' : ''}`} onClick={() => { set({ selected: id }); stage?.focus(id) }} onDoubleClick={enter}>
      <canvas ref={canvas} />
      <div className="cr-s3-monitor-bar">
        <IconCamera size={14} /><span>{name}</span>
        <button title={t('studio3d.locate')} onClick={(e) => { e.stopPropagation(); set({ selected: id }); stage?.focus(id) }}><IconLocate /></button>
        <button title={t(inside ? 'studio3d.exitCamera' : 'studio3d.enterCamera')} className={inside ? 'is-on' : ''} onClick={(e) => { e.stopPropagation(); enter() }}><IconEnter /></button>
      </div>
    </div>
  )
}

export function Monitors({ stage }: { stage: StudioStage | null }) {
  const spec = useStudio((s) => s.spec)
  const [top, setTop] = useState(false)
  const toggleTop = () => {
    if (!stage) return
    if (top) stage.home()
    else stage.topView()
    useStudio.getState().set({ view: null })
    setTop(!top)
  }
  return (
    <aside className="cr-s3-monitors">
      <h3>{t('studio3d.monitors')}</h3>
      <button className={`cr-s3-topview${top ? ' is-on' : ''}`} onClick={toggleTop}>{t(top ? 'studio3d.back3d' : 'studio3d.topView')}</button>
      {spec?.cameras.map((c, i) => <Tile key={c.id} stage={stage} id={c.id} name={c.name || t('studio3d.cameraN', i + 1)} />)}
    </aside>
  )
}
