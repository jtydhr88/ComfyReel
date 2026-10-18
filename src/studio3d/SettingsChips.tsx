import { useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { IconClock, IconFrame } from '../ui/icons'
import { Popover } from '../ui/Popover'
import { RATIOS, type StudioSettings } from './projects'

export function SettingsChips({ value, onChange }: { value: StudioSettings; onChange: (v: StudioSettings) => void }) {
  const ratioRef = useRef<HTMLButtonElement>(null)
  const timeRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<'ratio' | 'time' | null>(null)
  const auto = value.duration === 'auto'
  return (
    <>
      <button ref={ratioRef} className="cr-s3-chip" onClick={() => setOpen(open === 'ratio' ? null : 'ratio')}><IconFrame />{value.aspect}</button>
      <button ref={timeRef} className="cr-s3-chip" onClick={() => setOpen(open === 'time' ? null : 'time')}><IconClock />{auto ? t('studio3d.auto') : t('studio3d.seconds', value.duration)}</button>
      <Popover anchor={ratioRef.current} open={open === 'ratio'} onClose={() => setOpen(null)} placement="bottom" className="cr-s3-pop">
        <div className="cr-s3-ratios">
          {RATIOS.map((r) => <button key={r} className={r === value.aspect ? 'is-active' : ''} onClick={() => { onChange({ ...value, aspect: r }); setOpen(null) }}>{r}</button>)}
        </div>
      </Popover>
      <Popover anchor={timeRef.current} open={open === 'time'} onClose={() => setOpen(null)} placement="bottom" className="cr-s3-pop">
        <label className="cr-s3-switch">
          <span>{t('studio3d.autoDuration')}</span>
          <input type="checkbox" checked={auto} onChange={(e) => onChange({ ...value, duration: e.target.checked ? 'auto' : 10 })} />
        </label>
        {!auto && (
          <label className="cr-s3-slider">
            <input type="range" min={5} max={60} value={value.duration} onChange={(e) => onChange({ ...value, duration: Number(e.target.value) })} />
            <span>{t('studio3d.seconds', value.duration)}</span>
          </label>
        )}
      </Popover>
    </>
  )
}
