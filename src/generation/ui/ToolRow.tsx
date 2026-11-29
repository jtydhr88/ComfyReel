import { useState } from 'react'

import { t } from '../../platform/i18n'
import { toast } from '../../ui/Toast'
import { setToolWorkflow } from '../customWorkflows'
import { overridable, type Route, type RouteRow } from '../routes'
import { setToolPrompt, useToolPrompts } from '../toolPrompts'
import type { PromptEntry } from '../toolPromptList'
import '../../styles/gen-settings.css'

function PromptField({ entry }: { entry: PromptEntry }) {
  const saved = useToolPrompts((s) => s.texts[entry.id])
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? saved ?? entry.builtin
  const changed = !!saved
  const save = (text: string | null) => {
    setDraft(null)
    void setToolPrompt(entry.id, text, entry.builtin).catch((e) => toast(e instanceof Error ? e.message : String(e), true))
  }
  return (
    <div className="cr-tool-prompt">
      <span>{entry.label}{changed && <em>{t('toolPrompt.edited')}</em>}</span>
      <textarea rows={3} value={value} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== null) save(draft) }} />
      {changed && <button onClick={() => save(null)}>{t('toolPrompt.reset')}</button>}
    </div>
  )
}

interface Props { route: Route; row: RouteRow; own: string | undefined; files: string[]; prompts: PromptEntry[]; onChange: () => void }

/** One tool in the Custom workflows dialog: the workflow it runs, the choice of a workflow of its own, and its fixed prompts. */
export function ToolRow({ route, row, own, files, prompts, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const pick = (file: string) => void setToolWorkflow(route.id, file || null).then(onChange, (e) => toast(e instanceof Error ? e.message : String(e), true))
  return (
    <div className="cr-workflows-route">
      <span>{row.name}</span>
      <span className={row.custom ? 'is-custom' : ''}>{row.workflow}</span>
      {row.notes.map((note) => <small key={note}>{note}</small>)}
      {(overridable(route) || prompts.length > 0) && (
        <div className="cr-tool-controls">
          {overridable(route) && (
            <select value={own && files.includes(own) ? own : ''} aria-label={t('toolPrompt.workflow', row.name)} onChange={(e) => pick(e.target.value)}>
              <option value="">{t('toolPrompt.followBase', t(`customWorkflows.action.${route.uses}`))}</option>
              {files.map((f) => <option key={f} value={f}>{t('toolPrompt.ownWorkflow', f.replace(/\.json$/, ''))}</option>)}
            </select>
          )}
          {prompts.length > 0 && <button className={open ? 'is-on' : ''} onClick={() => setOpen(!open)}>{t('toolPrompt.prompts', prompts.length)}</button>}
        </div>
      )}
      {open && (
        <div className="cr-tool-prompts">
          <small>{t('toolPrompt.hint')}</small>
          {prompts.map((p) => <PromptField key={p.id} entry={p} />)}
        </div>
      )}
    </div>
  )
}
