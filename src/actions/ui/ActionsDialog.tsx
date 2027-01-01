import { useEffect, useRef, useState } from 'react'

import { checkAction, problemText, readWorkflow } from '../../actionkit/check'
import { isStale, relink } from '../../actionkit/link'
import { suggestIo } from '../../actionkit/markers'
import { createAction } from '../../actionkit/rebind'
import type { ActionDef, ObjectInfo } from '../../actionkit/types'
import { saveBlob } from '../../platform/download'
import { t } from '../../platform/i18n'
import { ask } from '../../ui/ask'
import { useEscape } from '../../ui/escape'
import { IconClose, IconDownload, IconPencil, IconTrash, IconUpload } from '../../ui/icons'
import { attempt } from '../../ui/Toast'
import { asImported, parsed, whereShown } from '../describe'
import { reloadObjectInfo } from '../objectInfo'
import { deleteAction, saveAction } from '../registry'
import { loadSources, sourceGraph, useSources } from '../sources'
import { useActions } from '../store'
import { ActionEditor } from './ActionEditor'
import { SourceLine } from './SourceLine'
import '../../styles/generation.css'
import '../../styles/workflows.css'

const fileBase = (name: string) => name.replace(/(\.api)?\.json$/i, '')

export function ActionsDialog() {
  const { open, list } = useActions()
  const hashes = useSources((s) => s.hashes)
  const [info, setInfo] = useState<ObjectInfo | null>(null)
  const [infoError, setInfoError] = useState('')
  const [draft, setDraft] = useState<{ def: ActionDef; key: number; fresh: boolean } | null>(null)
  const [problem, setProblem] = useState('')
  const fresh = useRef<HTMLInputElement>(null)
  const importer = useRef<HTMLInputElement>(null)
  const close = () => {
    setDraft(null)
    setProblem('')
    useActions.setState({ open: false })
  }
  useEscape(() => (draft ? setDraft(null) : close()), open)
  useEffect(() => {
    if (!open) return
    setInfoError('')
    attempt(loadSources())
    reloadObjectInfo().then(setInfo, (e: unknown) => setInfoError(e instanceof Error ? e.message : String(e)))
  }, [open])
  if (!open) return null

  const edit = (def: ActionDef, isNew = false) => setDraft({ def, key: Date.now(), fresh: isNew })

  const fromWorkflow = async (file: File | undefined) => {
    if (!file || !info) return
    const read = readWorkflow(await file.text())
    if ('problem' in read) return setProblem(`${file.name}: ${problemText(read.problem, t)}`)
    setProblem('')
    edit(createAction({ name: fileBase(file.name), workflow: read.graph, io: suggestIo(read.graph, info) }), true)
  }

  const fromExport = async (file: File | undefined) => {
    if (!file) return
    const def = asImported(parsed(await file.text()), list.map((a) => a.id))
    if (!def) return setProblem(t('actions.notAction', file.name))
    setProblem('')
    edit(def, true)
  }

  const refresh = async (def: ActionDef, path: string, objects: ObjectInfo) => {
    const graph = await sourceGraph(path)
    if (!graph) return
    const next = relink(def, graph, hashes[path])
    const settled = !next.unmatched.length && !next.unmatchedOutputs.length && !checkAction(next.def, objects).some((p) => p.level === 'error')
    if (settled) await saveAction(next.def)
    else edit(next.def)
  }

  const remove = async (def: ActionDef) => {
    if (!await ask({ title: t('actions.delete', def.name), message: t('actions.deleteConfirm', def.name), confirm: t('home.delete'), danger: true })) return
    await deleteAction(def.id)
  }

  const exportOne = (def: ActionDef) => saveBlob(new Blob([JSON.stringify(def, null, 2)], { type: 'application/json' }), `${def.name.replace(/[\\/:*?"<>|]/g, '_')}.json`)

  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-dialog cr-actions" role="dialog" aria-label={t('actions.title')} onClick={(e) => e.stopPropagation()}>
        <header><b>{t(draft ? (draft.fresh ? 'actions.new' : 'actions.edit.title') : 'actions.title')}</b><button aria-label={t('tbc.close')} onClick={close}><IconClose size={16} /></button></header>
        {infoError && <p className="cr-form"><small className="cr-notice is-error">{t('actions.noInfo', infoError)}</small></p>}
        {draft && info ? <ActionEditor key={draft.key} start={draft.def} fresh={draft.fresh} info={info} onDone={() => setDraft(null)} /> : (
          <div className="cr-form">
            <small className="cr-workflows-hint">{t('actions.intro')}</small>
            <div className="cr-act-top">
              <button className="is-primary" disabled={!info} onClick={() => fresh.current?.click()}><IconUpload size={14} />{t('actions.new')}</button>
              <button onClick={() => importer.current?.click()}>{t('actions.import')}</button>
            </div>
            <small className="cr-workflows-hint">{t('actions.newHint')} {t('links.hint')}</small>
            {problem && <small className="cr-notice is-error">{problem}</small>}
            {list.length ? (
              <ul className="cr-act-list">
                {list.map((def) => (
                  <li key={def.id}>
                    <span>
                      <b>{def.name}</b><small>{whereShown(def)}</small>
                      {def.source && (
                        <SourceLine path={def.source.path} stale={isStale(def, hashes)} onRelink={info ? () => attempt(refresh(def, def.source!.path, info)) : undefined} />
                      )}
                    </span>
                    <button title={t('actions.editOne', def.name)} aria-label={t('actions.editOne', def.name)} disabled={!info} onClick={() => edit(def)}><IconPencil size={14} /></button>
                    <button title={t('actions.export', def.name)} aria-label={t('actions.export', def.name)} onClick={() => exportOne(def)}><IconDownload size={14} /></button>
                    <button title={t('actions.delete', def.name)} aria-label={t('actions.delete', def.name)} onClick={() => attempt(remove(def))}><IconTrash size={14} /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="cr-act-empty">{t('actions.empty')}</p>}
          </div>
        )}
        <input ref={fresh} type="file" accept=".json,application/json" hidden onChange={(e) => { attempt(fromWorkflow(e.target.files?.[0])); e.target.value = '' }} />
        <input ref={importer} type="file" accept=".json,application/json" hidden onChange={(e) => { attempt(fromExport(e.target.files?.[0])); e.target.value = '' }} />
      </div>
    </div>
  )
}
