import { useMemo, useRef, useState } from 'react'

import { ExposePanel } from '../../actionkit/ExposePanel'
import { checkAction, problemText, readWorkflow } from '../../actionkit/check'
import { unlink } from '../../actionkit/link'
import { rebind, retargetInput, retargetOutput, withIo } from '../../actionkit/rebind'
import type { ActionDef, ObjectInfo } from '../../actionkit/types'
import { t } from '../../platform/i18n'
import { IconUpload } from '../../ui/icons'
import { attempt } from '../../ui/Toast'
import { saveAction } from '../registry'
import { ACTION_UI } from './controls'
import { SourceLine } from './SourceLine'

interface Props {
  start: ActionDef
  fresh: boolean
  info: ObjectInfo
  onDone: () => void
}

export function ActionEditor({ start, fresh, info, onDone }: Props) {
  const [def, setDef] = useState(start)
  const [fileProblem, setFileProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const replace = useRef<HTMLInputElement>(null)
  const problems = useMemo(() => checkAction(def, info), [def, info])
  const errors = problems.filter((p) => p.level === 'error')
  const ready = !!def.name.trim() && !errors.length && !saving

  const swap = async (file: File | undefined) => {
    if (!file) return
    const read = readWorkflow(await file.text())
    if ('problem' in read) return setFileProblem(problemText(read.problem, t))
    setFileProblem('')
    setDef(rebind(unlink(def), read.graph).def)
  }

  const save = async () => {
    setSaving(true)
    try {
      await saveAction({ ...def, name: def.name.trim(), description: def.description?.trim() || undefined })
      onDone()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cr-form cr-act-editor">
      <div className="cr-act-fields">
        <label><span>{t('actions.edit.name')}</span><ACTION_UI.TextField label={t('actions.edit.name')} value={def.name} onChange={(name) => setDef({ ...def, name })} /></label>
        <label>
          <span>{t('actions.edit.description')}</span>
          <ACTION_UI.TextField
            label={t('actions.edit.description')}
            placeholder={t('actions.edit.descriptionHint')}
            value={def.description ?? ''}
            onChange={(description) => setDef({ ...def, description })}
          />
        </label>
      </div>
      {def.source && <SourceLine path={def.source.path} onUnlink={() => setDef(unlink(def))} />}
      {!fresh && (
        <div className="cr-act-replace">
          <small className="cr-workflows-hint">{t('actions.edit.replaceHint')}</small>
          <button onClick={() => replace.current?.click()}><IconUpload size={14} />{t('actions.edit.replace')}</button>
        </div>
      )}
      {fileProblem && <small className="cr-notice is-error">{fileProblem}</small>}
      <ExposePanel
        graph={def.workflow}
        objectInfo={info}
        io={def.io}
        nodes={def.nodes}
        onChange={(io) => setDef(withIo(def, io))}
        onRetargetInput={(i, w) => setDef(retargetInput(def, i, w))}
        onRetargetOutput={(i, n) => setDef(retargetOutput(def, i, n))}
        t={t}
        ui={ACTION_UI}
      />
      {problems.length > 0 && (
        <ul className="cr-act-problems">
          {problems.map((p, i) => <li key={i} className={`cr-notice ${p.level === 'error' ? 'is-error' : 'is-warn'}`}>{problemText(p, t)}</li>)}
        </ul>
      )}
      <footer className="cr-act-footer">
        <button onClick={onDone}>{t('ask.cancel')}</button>
        <button className="is-primary" disabled={!ready} onClick={() => attempt(save())}>{t('actions.edit.save')}</button>
      </footer>
      <input ref={replace} type="file" accept=".json,application/json" hidden onChange={(e) => { attempt(swap(e.target.files?.[0])); e.target.value = '' }} />
    </div>
  )
}
