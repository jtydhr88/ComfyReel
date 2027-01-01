import type { ActionDef, ActionSource, ObjectInfo, PromptGraph } from '../actionkit/types'
import type { SourceList } from '../actions/sources'
import type { CustomAction } from '../generation/customMarkers'
import { ownTool, TOOL_WORKFLOWS } from '../generation/routes'
import type { ComfyApi } from './host'

const PICKS = `/comfyreel/prefs/${TOOL_WORKFLOWS}`

const workflowUrl = (feature: string, file: string, source?: ActionSource) =>
  `/comfyreel/custom-workflows/${feature}/${encodeURIComponent(file)}${source ? `?${new URLSearchParams({ ...source })}` : ''}`

const jsonBody = (body: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export function serverOf(api: ComfyApi) {
  async function ask<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await api.fetchApi(path, { method, cache: 'no-store', ...(body === undefined ? {} : jsonBody(body)) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error ?? `${path}: ${res.status}`)
    return data as T
  }

  const saveWorkflow = (feature: string, file: string, graph: PromptGraph, source?: ActionSource) => ask(workflowUrl(feature, file, source), 'PUT', graph)

  async function pickForTool(feature: CustomAction, file: string) {
    const tool = ownTool(feature)
    if (!tool) return
    const { value } = await ask<{ value: Record<string, string> | null }>(PICKS)
    await ask(PICKS, 'PUT', { value: { ...value, [tool]: file } })
  }

  return {
    sources: () => ask<SourceList>('/comfyreel/sources'),
    actions: async () => (await ask<{ actions: ActionDef[] }>('/comfyreel/custom-actions')).actions,
    objectInfo: () => ask<ObjectInfo>('/object_info'),
    saveAction: (def: ActionDef) => ask(`/comfyreel/custom-actions/${encodeURIComponent(def.id)}`, 'PUT', def),
    push: async (path: string, graph: PromptGraph) => (await ask<{ hash: string }>(`/comfyreel/sources?${new URLSearchParams({ path })}`, 'PUT', graph)).hash,
    move: (from: string, to: string) => ask('/comfyreel/sources/move', 'POST', { from, to }),
    files: async (feature: string) => (await ask<{ files: string[] }>(`/comfyreel/custom-workflows/${feature}`)).files,
    saveWorkflow,
    addWorkflow: async (feature: CustomAction, file: string, graph: PromptGraph, source: ActionSource) => {
      await pickForTool(feature, file)
      await saveWorkflow(feature, file, graph, source)
    },
    unlinkWorkflow: async (feature: string, file: string) => saveWorkflow(feature, file, await ask<PromptGraph>(workflowUrl(feature, file))),
  }
}
