import { useEffect, useRef, useState } from 'react'

import { t } from '../../platform/i18n'
import { IconClose, IconTrash, IconUpload } from '../../ui/icons'
import { toast } from '../../ui/Toast'
import { loadSources, useSources } from '../../actions/sources'
import { SourceLine } from '../../actions/ui/SourceLine'
import { ask } from '../../ui/ask'
import { asModel, checkWorkflow, CUSTOM_ACTIONS, parseApiWorkflow, type Check, type CustomAction, type CustomGroup } from '../customMarkers'
import {
  deleteCustomWorkflow, ownWorkflows, readCustomWorkflow, relinkCustomWorkflow, saveCustomWorkflow, unlinkCustomWorkflow, useWorkflowConfig,
} from '../customWorkflows'
import { describeRoute, ROUTES, rulesText, type Own, type RouteGroup } from '../routes'
import { toolPromptList } from '../toolPromptList'
import { ToolRow } from './ToolRow'
import { useEscape } from '../../ui/escape'
import '../../styles/generation.css'
import '../../styles/workflows.css'

const GROUPS: CustomGroup[] = ['image', 'tools', 'video', 'videoTools', 'audio']
const ROUTE_GROUPS: RouteGroup[] = ['image', 'video', 'other']

const nameOf = (file: string) => file.replace(/\.json$/, '')

export function WorkflowsDialog() {
  const { open, files, tools } = useWorkflowConfig()
  const { hashes, workflows } = useSources()
  const [checks, setChecks] = useState<Record<string, Check>>({})
  const [own, setOwn] = useState<Record<string, Own>>({})
  const upload = useRef<HTMLInputElement>(null)
  const target = useRef<CustomAction>('generate')
  const run = (p: Promise<unknown>) => void p.catch((e) => toast(e instanceof Error ? e.message : String(e), true))

  useEffect(() => {
    if (!open) return
    let alive = true
    const all = CUSTOM_ACTIONS.flatMap(({ id }) => (files[id] ?? []).map((file) => [id, file] as const))
    const read = Promise.all(all.map(async ([id, file]) => {
      const graph = await readCustomWorkflow(id, file).catch(() => null)
      return graph ? [[`${id}/${file}`, checkWorkflow(graph, id)] as const] : []
    }))
    run(Promise.all([read, ownWorkflows(tools)]).then(([rows, mine]) => {
      if (!alive) return
      setChecks(Object.fromEntries(rows.flat()))
      setOwn(mine)
    }))
    return () => { alive = false }
  }, [open, files, tools])

  useEffect(() => { if (open) run(loadSources()) }, [open])

  // a prompt being edited is saved when its box loses the focus: the first Escape leaves the box, the next one closes the dialog
  useEscape(() => (document.activeElement instanceof HTMLTextAreaElement ? document.activeElement.blur() : useWorkflowConfig.setState({ open: false })), open)
  if (!open) return null
  const prompts = toolPromptList()
  const close = () => useWorkflowConfig.setState({ open: false })

  const add = async (action: CustomAction, file: File | undefined) => {
    if (!file) return
    const graph = parseApiWorkflow(await file.text())
    const { errors, warnings } = checkWorkflow(graph, action)
    if (errors.length) throw new Error(`${file.name}: ${errors.join(' ')}`)
    await saveCustomWorkflow(action, file.name, graph)
    if (warnings.length) toast(t('customWorkflows.warned', file.name, warnings.join(' ')), true)
  }

  const remove = async (action: CustomAction, file: string) => {
    const name = nameOf(file)
    if (!await ask({ title: t('customWorkflows.delete', name), message: t('customWorkflows.deleteConfirm', name), confirm: t('home.delete'), danger: true })) return
    await deleteCustomWorkflow(action, file)
  }

  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-dialog cr-workflows" onClick={(e) => e.stopPropagation()}>
        <header><b>{t('customWorkflows.title')}</b><button onClick={close}><IconClose size={16} /></button></header>
        <div className="cr-form">
          <small className="cr-workflows-hint">{t('customWorkflows.intro')} {t('links.hint')}</small>
          <div className="cr-workflows-agent">
            <small className="cr-workflows-hint">{t('customWorkflows.agentHint')}</small>
            <button onClick={() => void navigator.clipboard.writeText(rulesText()).then(() => toast(t('customWorkflows.copied')))}>{t('customWorkflows.copyRules')}</button>
          </div>
          {GROUPS.map((group) => (
            <div key={group} className="cr-workflows-group">
              <h4>{t(`customWorkflows.group.${group}`)}</h4>
              {CUSTOM_ACTIONS.filter((a) => a.group === group).map(({ id }) => (
                <div key={id} className="cr-workflows-row">
                  <span>{t(`customWorkflows.action.${id}`)}<small>{t(asModel(id) ? 'customWorkflows.asModel' : 'customWorkflows.replaces')}</small></span>
                  <div className="cr-workflows-files">
                    {(files[id] ?? []).map((f) => {
                      const check = checks[`${id}/${f}`]
                      const link = workflows.find((w) => w.action === id && w.file === f)
                      return (
                        <div key={f} className="cr-workflows-file">
                          <span title={f}>{nameOf(f)}</span>
                          <button title={t('customWorkflows.delete', nameOf(f))} onClick={() => run(remove(id, f))}><IconTrash size={14} /></button>
                          {link && (
                            <SourceLine
                              path={link.path}
                              stale={!!hashes[link.path] && hashes[link.path] !== link.hash}
                              onRelink={() => run(relinkCustomWorkflow(id, f, { path: link.path, hash: hashes[link.path] }))}
                              onUnlink={() => run(unlinkCustomWorkflow(id, f))}
                            />
                          )}
                          {(check?.errors.length ?? 0) > 0 && <small className="cr-notice is-error">{check!.errors.join(' ')}</small>}
                          {(check?.warnings.length ?? 0) > 0 && <small className="cr-notice is-warn">{check!.warnings.join(' ')}</small>}
                        </div>
                      )
                    })}
                    {!files[id]?.length && <em>{t('customWorkflows.none')}</em>}
                  </div>
                  <button title={t('customWorkflows.upload')} onClick={() => { target.current = id; upload.current?.click() }}><IconUpload size={14} /></button>
                </div>
              ))}
            </div>
          ))}
          <div className="cr-workflows-group">
            <h4>{t('customWorkflows.usedBy')}</h4>
            <small className="cr-workflows-hint">{t('customWorkflows.usedByHint')}</small>
            {ROUTE_GROUPS.map((group) => (
              <div key={group} className="cr-workflows-routes">
                <h5>{t(`customWorkflows.routeGroup.${group}`)}</h5>
                {ROUTES.filter((r) => r.group === group).map((r) => (
                  <ToolRow
                    key={r.id}
                    route={r}
                    row={describeRoute(r, own[r.id])}
                    picked={tools[r.id]}
                    files={r.uses ? files[r.uses] ?? [] : []}
                    prompts={prompts.filter((p) => p.tool === r.id)}
                  />
                ))}
              </div>
            ))}
          </div>
          <small className="cr-workflows-hint">{t('customWorkflows.where')}</small>
          <input ref={upload} type="file" accept=".json,application/json" hidden onChange={(e) => { run(add(target.current, e.target.files?.[0])); e.target.value = '' }} />
        </div>
      </div>
    </div>
  )
}
