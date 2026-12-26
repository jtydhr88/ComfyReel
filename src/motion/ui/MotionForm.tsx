import { useMemo, useRef, useState } from 'react'

import { isMediaKind } from '../../actionkit/io'
import { ParamsForm } from '../../actionkit/ParamsForm'
import type { ActionInput } from '../../actionkit/types'
import { ACTION_UI } from '../../actions/ui/controls'
import { shownName } from '../../canvas/derive'
import { useReel, type MotionNode } from '../../canvas/store'
import { t } from '../../platform/i18n'
import { IconClose, IconScript } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { feeds, heldModels, ownValues } from '../film'
import { partsOf, type Part, type Taken } from '../names'
import '../../styles/actions.css'
import '../../styles/motion.css'

function useParts(id: string): Part[] {
  const parts = useReel(() => JSON.stringify(partsOf(id)))
  return useMemo(() => JSON.parse(parts), [parts])
}

function TakeName({ parts, taken, onPick }: { parts: Part[]; taken?: Taken; onPick: (from?: Part) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = parts.find((p) => p.node === taken?.node && p.part === taken.part)
  const label = current ? t('motion.takenFrom', current.label) : t('motion.take')
  const pick = (from?: Part) => {
    setOpen(false)
    onPick(from)
  }
  return (
    <>
      <button ref={ref} className={`cr-act-icon${current ? ' is-active' : ''}`} title={label} aria-label={label} onClick={() => setOpen(!open)}><IconScript size={14} /></button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} placement="bottom" className="cr-zoom-menu cr-motion-parts">
        {parts.map((p) => <button key={`${p.node}:${p.part}`} title={p.text} className={p === current ? 'is-active' : ''} onClick={() => pick(p)}>{p.label}</button>)}
        {current && <button onClick={() => pick()}><IconClose size={12} />{t('motion.untake')}</button>}
      </Popover>
    </>
  )
}

export function MotionForm({ node }: { node: MotionNode }) {
  const patch = useReel((s) => s.patch)
  const parts = useParts(node.id)
  const { film, taken = {} } = node.data
  if (!film) return null
  const values = ownValues(node)
  const fed = feeds(node)
  const held = heldModels(node)
  const set = (key: string, value: unknown, from?: Part) => {
    const { [key]: _, ...rest } = taken
    patch(node.id, { film: { ...film, values: { ...film.values, [key]: value } }, taken: from ? { ...rest, [key]: { node: from.node, part: from.part } } : rest })
  }
  const files = film.io.inputs.filter((it) => isMediaKind(it.kind))
  const fields = film.io.inputs.filter((it) => !isMediaKind(it.kind))
  const names = [...new Set(fields.flatMap((it) => it.part ?? []))]
  const row = (it: ActionInput) => (
    <div key={it.key} className="cr-motion-row">
      <ParamsForm io={{ inputs: [{ ...it, part: undefined }], outputs: [] }} values={values} onChange={(v) => set(it.key, v[it.key])} t={t} ui={ACTION_UI} />
      {it.kind === 'text' && (parts.length > 0 || taken[it.key]) && <TakeName parts={parts} taken={taken[it.key]} onPick={(from) => set(it.key, from?.text ?? values[it.key], from)} />}
    </div>
  )
  return (
    <div className="cr-motion-form nodrag nopan nowheel">
      {fields.filter((it) => !it.part).map(row)}
      {names.map((part) => (
        <section key={part} className="ak-part" aria-label={part}>
          <h4 className="ak-part-name">{part}</h4>
          {fields.filter((it) => it.part === part).map(row)}
        </section>
      ))}
      {files.length > 0 && (
        <ul className="cr-act-inputs">
          {files.map((it) => {
            const from = fed[it.key]
            const own = held[it.key]?.name ?? String(it.default ?? '').replace(/ \[\w+\]$/, '')
            return (
              <li key={it.key} className={it.required && !from && !own ? 'is-missing' : ''}>
                <span>{it.label}</span><small>{from ? shownName(from.data) : own || t('actions.node.connect', t(`actionkit.kind.${it.kind}`))}</small>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function MotionFiles({ node }: { node: MotionNode }) {
  const patch = useReel((s) => s.patch)
  const { files = [] } = node.data
  if (!files.length) return null
  return (
    <ul className="cr-act-inputs cr-motion-files nodrag">
      {files.map((f) => (
        <li key={f.src}>
          <span title={f.name}>{f.name}</span><small>{t(`motion.file.${f.kind}`)}</small>
          <button className="cr-act-icon" title={t('motion.removeFile', f.name)} aria-label={t('motion.removeFile', f.name)}
            onClick={() => patch(node.id, { files: files.filter((x) => x !== f) })}><IconClose size={12} /></button>
        </li>
      ))}
    </ul>
  )
}
