import { useEffect, useRef, useState } from 'react'

import { t } from '../../platform/i18n'
import { IconClose, IconTrash, IconUpload } from '../../ui/icons'
import { toast } from '../../ui/Toast'
import { ask } from '../../ui/ask'
import type { PromptGraph } from '../../platform/comfy/api'
import { asModel, checkWorkflow, CUSTOM_ACTIONS, parseApiWorkflow, type CustomAction, type CustomGroup } from '../customMarkers'
import { assignedGraphs, deleteCustomWorkflow, listCustomWorkflows, ownWorkflows, readCustomWorkflow, saveCustomWorkflow, setCustomWorkflow, useWorkflowConfig } from '../customWorkflows'
import { describeRoute, ROUTES, rulesText, type Own, type RouteGroup } from '../routes'
import { toolPromptList } from '../toolPromptList'
import { ToolRow } from './ToolRow'
import { useEscape } from '../../ui/escape'
import '../../styles/generation.css'

const GROUPS: CustomGroup[] = ['image', 'tools', 'video', 'videoTools', 'audio']
const ROUTE_GROUPS: RouteGroup[] = ['image', 'video', 'other']

async function problemsOf(action: CustomAction, file: string): Promise<string[]> {
  const graph = await readCustomWorkflow(action, file)
  return graph ? checkWorkflow(graph, action).errors : []
}

type PerAction = Partial<Record<CustomAction, string[]>>

export function WorkflowsDialog() {
  const { open, config, tools } = useWorkflowConfig()
  const [files, setFiles] = useState<PerAction>({})
  const [problems, setProblems] = useState<PerAction>({})
  const [notes, setNotes] = useState<PerAction>({})
  const [graphs, setGraphs] = useState<Partial<Record<CustomAction, PromptGraph>>>({})
  const [own, setOwn] = useState<Record<string, Own>>({})
  const [changed, setChanged] = useState(0)
  const upload = useRef<HTMLInputElement>(null)
  const target = useRef<CustomAction>('generate')
  const run = (p: Promise<unknown>) => void p.catch((e) => toast(e instanceof Error ? e.message : String(e), true))

  useEffect(() => {
    if (!open) return
    let alive = true
    const lists = Promise.all(CUSTOM_ACTIONS.map(async ({ id }) => [id, await listCustomWorkflows(id)] as const))
    run(Promise.all([lists, assignedGraphs(config), ownWorkflows(tools)]).then(([rows, assigned, mine]) => {
      if (!alive) return
      setFiles(Object.fromEntries(rows))
      setGraphs(assigned)
      setOwn(mine)
      const checks = Object.entries(assigned).map(([id, graph]) => [id, checkWorkflow(graph, id as CustomAction)] as const)
      setProblems(Object.fromEntries(checks.map(([id, c]) => [id, c.errors])))
      setNotes(Object.fromEntries(checks.map(([id, c]) => [id, c.warnings])))
    }))
    return () => { alive = false }
  }, [open, config, tools, changed])

  // a prompt being edited is saved when its box loses the focus: the first Escape leaves the box, the next one closes the dialog
  useEscape(() => (document.activeElement instanceof HTMLTextAreaElement ? document.activeElement.blur() : useWorkflowConfig.setState({ open: false })), open)
  if (!open) return null
  const prompts = toolPromptList()
  const close = () => useWorkflowConfig.setState({ open: false })

  const pick = async (action: CustomAction, file: string) => {
    if (file) {
      const errors = await problemsOf(action, file)
      if (errors.length) throw new Error(`${file}: ${errors.join(' ')}`)
    }
    await setCustomWorkflow(action, file || null)
  }

  const add = async (action: CustomAction, file: File | undefined) => {
    if (!file) return
    const graph = parseApiWorkflow(await file.text())
    const { errors, warnings } = checkWorkflow(graph, action)
    if (errors.length) throw new Error(`${file.name}: ${errors.join(' ')}`)
    await setCustomWorkflow(action, await saveCustomWorkflow(action, file.name, graph))
    if (warnings.length) toast(t('customWorkflows.warned', file.name, warnings.join(' ')), true)
    setChanged((n) => n + 1)
  }

  const remove = async (action: CustomAction, file: string) => {
    const name = file.replace(/\.json$/, '')
    if (!await ask({ title: t('customWorkflows.delete', name), message: t('customWorkflows.deleteConfirm', name), confirm: t('home.delete'), danger: true })) return
    await deleteCustomWorkflow(action, file)
    setChanged((n) => n + 1)
  }

  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-dialog cr-workflows" onClick={(e) => e.stopPropagation()}>
        <header><b>{t('customWorkflows.title')}</b><button onClick={close}><IconClose size={16} /></button></header>
        <div className="cr-form">
          <small className="cr-workflows-hint">{t('customWorkflows.intro')}</small>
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
                  <select value={files[id]?.includes(config[id] ?? '') ? config[id] : ''} onChange={(e) => run(pick(id, e.target.value))}>
                    <option value="">{t('customWorkflows.builtIn')}</option>
                    {(files[id] ?? []).map((f) => <option key={f} value={f}>{f.replace(/\.json$/, '')}</option>)}
                  </select>
                  <button title={t('customWorkflows.upload')} onClick={() => { target.current = id; upload.current?.click() }}><IconUpload size={14} /></button>
                  {config[id] && files[id]?.includes(config[id]) && (
                    <button title={t('customWorkflows.delete', config[id].replace(/\.json$/, ''))} onClick={() => run(remove(id, config[id]!))}><IconTrash size={14} /></button>
                  )}
                  {(problems[id]?.length ?? 0) > 0 && <small className="cr-notice is-error">{problems[id]!.join(' ')}</small>}
                  {(notes[id]?.length ?? 0) > 0 && <small className="cr-notice is-warn">{notes[id]!.join(' ')}</small>}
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
                    row={describeRoute(r, config, graphs, own[r.id])}
                    own={tools[r.id]}
                    files={r.uses ? files[r.uses] ?? [] : []}
                    prompts={prompts.filter((p) => p.tool === r.id)}
                    onChange={() => setChanged((n) => n + 1)}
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
