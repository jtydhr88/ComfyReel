import { useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { Options, OptionSlider } from '../generation/ui/Options'
import { IconAudio, IconChevron, IconFrame, IconGrid, IconLayers, IconMic, IconScissors } from '../ui/icons'
import { Popover } from '../ui/Popover'
import { AI_MODES, AI_RATIOS, AI_RESOLUTIONS, MAX_DURATION, summary, type AiEditParams, type AiMode } from './aiModes'

export const MODE_ICONS: Record<AiMode, typeof IconAudio> = { default: IconScissors, explainer: IconAudio, batchAd: IconLayers, talking: IconMic, montage: IconGrid }

export function AiModePicker({ value, disabled, onPick }: { value: AiMode; disabled: boolean; onPick: (mode: AiMode) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const Icon = MODE_ICONS[value]
  return (
    <>
      <button ref={ref} className={`cr-gen-pick${open ? ' is-open' : ''}`} disabled={disabled} onClick={() => setOpen(!open)}>
        <Icon size={16} />{t(`aiEdit.mode.${value}`)}<IconChevron />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-mode-menu cr-ai-modes">
        <div className="cr-mode-title">{t('aiEdit.modeTitle')}</div>
        {AI_MODES.map(({ id }) => {
          const ItemIcon = MODE_ICONS[id]
          return (
            <button key={id} className={id === value ? 'is-active' : ''} onClick={() => { onPick(id); setOpen(false) }}>
              <ItemIcon size={16} />
              <span><b>{t(`aiEdit.mode.${id}`)}</b><small>{t(`aiEdit.modeHint.${id}`)}</small></span>
            </button>
          )
        })}
      </Popover>
    </>
  )
}

export function AiParamsPicker({ params, disabled, onChange }: { params: AiEditParams; disabled: boolean; onChange: (p: Partial<AiEditParams>) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button ref={ref} className={`cr-gen-pick${open ? ' is-open' : ''}`} disabled={disabled} onClick={() => setOpen(!open)}>
        <IconFrame />{summary(params)}<IconChevron />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-settings">
        <Options title={t('aiEdit.ratio')} values={AI_RATIOS} value={params.ratio} label={(v) => v} onPick={(ratio) => onChange({ ratio })} grid />
        <OptionSlider title={t('aiEdit.length')} min={0} max={MAX_DURATION} step={1} value={params.duration} unit="s" onChange={(duration) => onChange({ duration })} />
        <Options title={t('aiEdit.resolution')} values={AI_RESOLUTIONS} value={params.resolution} label={(v) => v} onPick={(resolution) => onChange({ resolution })} />
      </Popover>
    </>
  )
}
