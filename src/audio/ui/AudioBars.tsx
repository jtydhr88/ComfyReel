import { useState } from 'react'

import { stamp, useRange } from '../trim'
import { deriveOp } from '../../canvas/derive'
import { t } from '../../platform/i18n'
import { addVoice } from '../../library/library'
import type { ReelNode } from '../../canvas/store'
import { IconClose, IconMinus, IconPlus } from '../../ui/icons'
import { attempt } from '../../ui/Toast'
import { IconBtn } from '../../tools/ui/Bar'
import { useTool } from '../../tools/mode'

const round = (v: number) => Math.round(v * 100) / 100

export function TrimBar({ node }: { node: ReelNode }) {
  const range = useRange((s) => s.range)
  const close = useTool((s) => s.close)
  const apply = () => {
    if (!range) return
    deriveOp(node, { type: 'trimAudio', start: round(range[0]), duration: round(range[1] - range[0]) }, t('pav.trimName', node.data.name), 'audio')
    close()
  }
  return (
    <>
      <button className="cr-tb-btn" onClick={close}><IconClose size={16} /><span>{t('tb.audio.trim')}</span></button>
      <span className="cr-gen-fill" />
      <span className="cr-tb-chip">{range ? `${stamp(range[0])} - ${stamp(range[1])}` : t('tb.audio.trimHint')}</span>
      <button className="cr-tb-save" disabled={!range} onClick={apply}>{t('tools.generate')}</button>
    </>
  )
}

export function SpeedBar({ node }: { node: ReelNode }) {
  const [rate, setRate] = useState(1)
  const close = useTool((s) => s.close)
  const fix = (v: number) => Math.round(Math.min(4, Math.max(0.1, v)) * 100) / 100
  const apply = () => {
    if (rate !== 1) deriveOp(node, { type: 'speedAudio', rate }, t('pav.speedName', node.data.name, rate), 'audio')
    close()
  }
  return (
    <>
      <button className="cr-tb-btn" onClick={close}><IconClose size={16} /><span>{t('tb.audio.speed')}</span></button>
      <span className="cr-tb-label">0.1x</span>
      <input className="cr-tb-range is-wide" type="range" min={0.1} max={4} step={0.05} value={rate} onChange={(e) => setRate(fix(Number(e.target.value)))} />
      <span className="cr-tb-label">4.0x</span>
      <div className="cr-tb-stepper">
        <button onClick={() => setRate((r) => fix(r - 0.1))}><IconMinus size={12} /></button>
        <input type="number" min={0.1} max={4} step={0.1} value={rate} onChange={(e) => setRate(fix(Number(e.target.value)))} />
        <span>x</span>
        <button onClick={() => setRate((r) => fix(r + 0.1))}><IconPlus size={12} /></button>
      </div>
      <button className="cr-tb-save" onClick={apply}>{t('tb.audio.applySpeed')}</button>
    </>
  )
}

export function NameBar({ src }: { src: string }) {
  const [name, setName] = useState('')
  const close = useTool((s) => s.close)
  const save = () => {
    attempt(addVoice(name.trim(), src))
    close()
  }
  return (
    <>
      <input
        className="cr-tb-text"
        autoFocus
        placeholder={t('tools.voiceName')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) save(); if (e.key === 'Escape') close() }}
      />
      <button className="cr-tb-save" disabled={!name.trim()} onClick={save}>{t('tb.save')}</button>
      <IconBtn icon={<IconClose size={16} />} title={t('tb.close')} onClick={close} />
    </>
  )
}
