import { create } from 'zustand'

import type { ActionSource, PromptGraph } from '../actionkit/types'
import { call } from '../platform/comfy/api'

export interface WorkflowLink extends ActionSource { action: string; file: string }

export interface SourceList { sources: ActionSource[]; workflows: WorkflowLink[] }

export const hashesOf = (sources: ActionSource[]): Record<string, string> => Object.fromEntries(sources.map((s) => [s.path, s.hash]))

export const useSources = create<{ hashes: Record<string, string>; workflows: WorkflowLink[] }>(() => ({ hashes: {}, workflows: [] }))

export async function loadSources() {
  const body = await call<SourceList>('/comfyreel/sources')
  useSources.setState({ hashes: hashesOf(body?.sources ?? []), workflows: body?.workflows ?? [] })
}

export const sourceGraph = (path: string) => call<PromptGraph>(`/comfyreel/sources/graph?${new URLSearchParams({ path })}`)

export const sourceName = (path: string) => path.replace(/^workflows\//, '').replace(/(\.app)?\.json$/i, '')
