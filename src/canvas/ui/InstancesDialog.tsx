import { useEffect, useState } from 'react'

import {
  addInstance, addIssue, instanceState, loadInstances, parseAddress, removeInstance, saveTarget, targetOptions, updateInstance, useInstances, type Instance,
} from '../../platform/comfy/instances'
import { t } from '../../platform/i18n'
import { useEscape } from '../../ui/escape'
import { IconClose, IconTrash } from '../../ui/icons'
import { useUi } from './uiState'
import '../../styles/canvas.css'

export function InstancesDialog() {
  const open = useUi((s) => s.instances)
  const { instances, statuses, target } = useInstances()
  const [label, setLabel] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState(8188)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => { if (open) loadInstances().catch((e) => setError(String(e))) }, [open])
  const close = () => useUi.setState({ instances: false })
  useEscape(close, open)
  if (!open) return null
  const run = (task: Promise<unknown>) => task.then(() => setError(''), (e) => setError(e instanceof Error ? e.message : String(e)))
  // one add at a time: the machine joins the list before the form clears, and a second press then would read as a duplicate
  const add = () => {
    if (adding) return
    const address = parseAddress(host.trim(), port)
    const issue = addIssue(label, address, instances)
    if (issue) return setError(issue)
    setAdding(true)
    return run(addInstance({ label, ...address }).then(() => { setLabel(''); setHost('') })).finally(() => setAdding(false))
  }
  const onKey = (e: React.KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && host.trim()) void add() }
  const targets = targetOptions(instances, statuses)
  const current = targets.find(([id]) => id === target)?.[0] ?? 'auto'
  const shown = targets.length > 2 ? targets : targets.filter(([id]) => id === 'local')
  const on = (id: string) => current === id || targets.length <= 2
  const toggle = (inst: Instance, enabled: boolean) => void run(updateInstance(inst.id, { enabled }))
  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-dialog cr-instances" onClick={(e) => e.stopPropagation()}>
        <header><b>{t('instances.title')}</b><button onClick={close}><IconClose size={16} /></button></header>
        <div className="cr-form">
          <small className="cr-instances-hint">{t('instances.hint')}</small>
          <h4>{t('runOn.title')}</h4>
          <div className="cr-instances-targets" role="radiogroup" aria-label={t('runOn.title')}>
            {shown.map(([id, name, hint]) => (
              <button key={id} role="radio" aria-checked={on(id)} className={on(id) ? 'is-active' : ''} onClick={() => void run(saveTarget(id))}>
                <b>{name}</b>{hint && <small>{hint}</small>}
              </button>
            ))}
          </div>
          <h4>{t('instances.list')}</h4>
          {instances.map((inst) => (
            <div key={inst.id} className="cr-form-row cr-instances-row">
              <span>{inst.label}<small>{inst.host}:{inst.port} · {inst.enabled ? instanceState(statuses[inst.id]) : t('instances.disabled')}</small></span>
              <label className="cr-check"><input type="checkbox" checked={inst.enabled} onChange={(e) => toggle(inst, e.target.checked)} />{t('instances.enabled')}</label>
              <button title={t('home.delete')} onClick={() => void run(removeInstance(inst.id))}><IconTrash size={14} /></button>
            </div>
          ))}
          <div className="cr-instances-add">
            <input className="cr-side-search" value={label} placeholder={t('instances.name')} onChange={(e) => setLabel(e.target.value)} onKeyDown={onKey} />
            <input className="cr-side-search" value={host} placeholder="192.168.0.140" onChange={(e) => setHost(e.target.value)} onKeyDown={onKey} />
            <input className="cr-side-search" type="number" min={1} max={65535} value={port} onChange={(e) => setPort(Number(e.target.value) || 8188)} onKeyDown={onKey} />
          </div>
          {error && <div className="cr-notice is-error">{error}</div>}
          <div className="cr-instances-foot">
            <button onClick={() => void run(loadInstances())}>{t('instances.refresh')}</button>
            <button className="cr-nt-apply" disabled={!host.trim() || adding} onClick={() => void add()}>{t('instances.add')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
