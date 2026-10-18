import { useRef, useState } from 'react'

import { t } from '../../platform/i18n'
import { notInstalled } from '../generate'
import { AUDIO_DURATIONS, modelOf, MODELS, SFX_DURATIONS } from '../models'
import { defaultSettings, type AudioSettings, type Settings } from '../settings'
import { isKind, useReel, type ReelNode } from '../../canvas/store'
import { IconChevron, IconSpark } from '../../ui/icons'
import { Popover } from '../../ui/Popover'

const eta = (s: number) => (s >= 60 ? `${Math.round(s / 60)}min` : `${s}s`)

const LENGTHS: Record<string, number[]> = { 'ace-step': AUDIO_DURATIONS, 'stable-audio': SFX_DURATIONS }

function withDuration(s: AudioSettings, model: string): AudioSettings {
  const list = LENGTHS[model]
  return list ? { ...s, duration: list.reduce((a, b) => (Math.abs(b - s.duration) < Math.abs(a - s.duration) ? b : a)) } : s
}

function switched(node: ReelNode, model: string): Settings {
  if (isKind(node, 'audio')) return withDuration({ ...node.data.settings, duration: defaultSettings('audio').duration }, model)
  if (isKind(node, 'image')) return { ...node.data.settings, ...defaultSettings('image'), background: undefined, steps: undefined }
  return node.data.settings
}

export function ModelPicker({ node }: { node: ReelNode }) {
  const patch = useReel((s) => s.patch)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const model = modelOf(node.data.model)
  return (
    <>
      <button ref={ref} className={`cr-gen-pick${open ? ' is-open' : ''}`} onClick={() => setOpen(!open)}>
        <IconSpark />{model?.label ?? t('gen.noModel')}<IconChevron />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-model-menu">
        {MODELS.filter((m) => m.kind === node.type).map((m) => {
          const missing = notInstalled(node, m.id)
          return (
            <button
              key={m.id}
              className={`cr-model-item${m.id === node.data.model ? ' is-active' : ''}`}
              disabled={!!missing.length}
              title={missing.join('\n')}
              onClick={() => {
                if (m.id !== node.data.model) patch(node.id, { model: m.id, settings: switched(node, m.id), ...(node.data.outputs.length ? {} : { aspect: undefined }) })
                setOpen(false)
              }}
            >
              <span className="cr-model-icon"><IconSpark /></span>
              <span className="cr-model-text"><b>{m.label}</b><small>{missing.length ? t('models.notInstalled', missing[0]) : m.desc}</small></span>
              <span className="cr-model-eta">{eta(m.eta)}</span>
            </button>
          )
        })}
      </Popover>
    </>
  )
}
