import { useEffect } from 'react'

import { t } from '../../platform/i18n'
import { H3_SLOTS, loadH3Files, setH3Weight, useH3Weights } from '../h3Weights'
import '../../styles/gen-settings.css'

/** Which weight files the built-in MiniMax H3 workflows load. A slot shows up only when there is something to choose. */
export function H3Weights() {
  const { picks, files } = useH3Weights()
  useEffect(() => { void loadH3Files() }, [])
  const rows = H3_SLOTS.map((slot) => {
    const pick = picks[slot.id]
    const others = [...new Set([...(files[slot.id] ?? []), ...(pick ? [pick] : [])])].filter((f) => f !== slot.file)
    return { slot, pick, others }
  }).filter((row) => row.others.length)
  if (!rows.length) return null
  return (
    <>
      <div className="cr-menu-title" title={t('h3Weights.hint')}>{t('h3Weights.title')}</div>
      {rows.map(({ slot, pick, others }) => (
        <label key={slot.id} className="cr-menu-pick" title={pick ?? slot.file}>
          <span>{t(`h3Weights.${slot.id}`)}</span>
          <select value={pick ?? slot.file} onChange={(e) => setH3Weight(slot.id, e.target.value)}>
            <option value={slot.file}>{t('h3Weights.builtIn')} ({slot.file})</option>
            {others.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      ))}
    </>
  )
}
