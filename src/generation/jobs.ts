import { create } from 'zustand'

import type { PromptGraph } from '../platform/comfy/api'
import { interrupt, queuePrompt, waitForFiles, type QueueState } from '../platform/comfy/queue'
import { buildGraph, canGenerate, inputKey, write, writes } from './generate'
import { shortId } from '../platform/id'
import { recordHistory } from '../library/library'
import type { Built } from './ops'
import { regenerated } from '../script/script'
import { isEdit, isKind, nodeById, useReel, type ReelNode } from '../canvas/store'
import { flush, pull } from '../canvas/sync'
import { finishRender } from '../timeline/export'
import { onComfyEvent } from '../platform/comfy/ws'

const AGENT_JOB = 'agent-'

export interface JobKind {
  prefix: string
  owns: (node: ReelNode) => boolean
  run: (nodeId: string) => Promise<void>
  stop: (node: ReelNode) => void
  resume: (node: ReelNode) => void
  sweep: () => void
}

let kinds: JobKind[] = []

const kindOf = (jobId: string) => kinds.find((k) => jobId.startsWith(k.prefix))

export type Phase = { ahead: number } | { since: number }

export const usePhase = create<Record<string, Phase>>(() => ({}))

export const usePrepared = create<Record<string, number>>(() => ({}))

export const useExecuting = create<Record<string, boolean>>(() => ({}))

const sizes = new Map<string, number>()
const cached = new Map<string, number>()
const loaders = new Map<string, Set<string>>()

const queuedHere = new Set<string>()

export const queuedThisSession = (promptId: string) => queuedHere.has(promptId)

function track(nodeId: string, promptId: string, queue: QueueState): boolean {
  if (nodeById(nodeId)?.data.job?.id !== promptId) return false
  const at = queue.pending.indexOf(promptId)
  const prev = usePhase.getState()[promptId]
  if (at >= 0) usePhase.setState({ [promptId]: { ahead: queue.running.length + at } })
  else if (!prev || 'ahead' in prev) usePhase.setState({ [promptId]: { since: Date.now() } })
  return true
}

async function watch(nodeId: string, promptId: string, result: string) {
  const { patch, setProgress } = useReel.getState()
  try {
    const files = await waitForFiles(promptId, result, (queue) => track(nodeId, promptId, queue))
    const node = nodeById(nodeId)
    if (!node || node.data.job?.id !== promptId) return
    const render = isEdit(node)
    const [next, ...queue] = node.data.job.queue ?? []
    patch(nodeId, { ...(render ? {} : { outputs: [...files, ...node.data.outputs], current: 0 }), job: next ? { id: next, started: Date.now(), result, queue } : null, error: '' })
    if (next) void follow(nodeId, next, result)
    const owner = render ? files[0] && finishRender(nodeId, files[0]) : node
    if (owner && (owner.type === 'image' || owner.type === 'video' || owner.type === 'audio')) {
      const { id: project } = useReel.getState()
      recordHistory(files.map((src) => ({ src, kind: owner.type as 'image' | 'video' | 'audio', name: owner.data.name, prompt: owner.data.prompt, project, node: owner.id, created: Date.now() })))
    }
  } catch (e) {
    const job = nodeById(nodeId)?.data.job
    if (job?.id !== promptId) return
    patch(nodeId, { job: null, error: e instanceof Error ? e.message : String(e), failedJob: promptId })
    for (const id of job.queue ?? []) void interrupt(id)
  } finally {
    setProgress(promptId, null)
    usePhase.setState(({ [promptId]: _, ...rest }) => rest, true)
    usePrepared.setState(({ [promptId]: _, ...rest }) => rest, true)
    useExecuting.setState(({ [promptId]: _, ...rest }) => rest, true)
    sizes.delete(promptId)
    cached.delete(promptId)
    loaders.delete(promptId)
  }
}

const held = (id: string, fn: () => Promise<void>) => (navigator.locks ? navigator.locks.request(`comfyreel-job-${id}`, fn) : fn())

const follow = (nodeId: string, promptId: string, result: string) => held(promptId, async () => {
  await pull()
  if (nodeById(nodeId)?.data.job?.id !== promptId) return
  await watch(nodeId, promptId, result)
  await flush()
})

async function compose(nodeId: string, jobId: string) {
  const { patch } = useReel.getState()
  try {
    const text = await write(nodeById(nodeId)!)
    const node = nodeById(nodeId)
    if (node?.data.job?.id !== jobId) return
    const kept = node.data.text.trim() ? [node.data.text] : []
    const versions = isKind(node, 'text') ? node.data.versions ?? [] : []
    patch(nodeId, isKind(node, 'script') ? { script: regenerated(node, text), job: null, error: '' } : { text, versions: [...new Set([...versions, ...kept, text])], job: null, error: '' })
  } catch (e) {
    if (nodeById(nodeId)?.data.job?.id === jobId) patch(nodeId, { job: null, error: e instanceof Error ? e.message : String(e) })
  }
}

async function enqueue(graph: PromptGraph): Promise<string> {
  const id = await queuePrompt(graph)
  queuedHere.add(id)
  sizes.set(id, Object.keys(graph).length)
  loaders.set(id, new Set(Object.keys(graph).filter((k) => /Load/.test(graph[k].class_type))))
  return id
}

export async function run(nodeId: string) {
  const node = nodeById(nodeId)
  if (!node || node.data.job || !canGenerate(node)) return
  const kind = kinds.find((k) => k.owns(node))
  if (kind) return void kind.run(nodeId)
  const { patch } = useReel.getState()
  patch(nodeId, { error: '', failedJob: undefined })
  try {
    const genKey = inputKey(node)
    if (writes(node)) {
      const id = AGENT_JOB + shortId()
      patch(nodeId, { job: { id, started: Date.now(), result: '' }, genKey })
      void held(id, () => compose(nodeId, id))
      return
    }
    const { graph, result } = await buildGraph(node)
    const id = await enqueue(graph)
    patch(nodeId, { job: { id, started: Date.now(), result, queue: [] }, genKey })
    void follow(nodeId, id, result)
    const runs = node.type === 'video' && !node.data.op ? node.data.settings.count : 1
    for (let i = 1; i < runs; i++) {
      const extra = await enqueue((await buildGraph(node)).graph)
      const job = nodeById(nodeId)?.data.job
      if (!job) return void interrupt(extra)
      patch(nodeId, { job: { ...job, queue: [...(job.queue ?? []), extra] } })
    }
  } catch (e) {
    patch(nodeId, { error: e instanceof Error ? e.message : String(e) })
  }
}

export async function runBuilt(nodeId: string, { graph, result }: Built) {
  const id = await enqueue(graph)
  useReel.getState().patch(nodeId, { job: { id, started: Date.now(), result, queue: [] } })
  void follow(nodeId, id, result)
}

export async function cancel(nodeId: string) {
  const node = nodeById(nodeId)
  const job = node?.data.job
  if (!job) return
  useReel.getState().patch(nodeId, { job: null })
  const kind = kindOf(job.id)
  if (kind) return kind.stop(node)
  if (job.id.startsWith(AGENT_JOB)) return
  for (const id of job.queue ?? []) await interrupt(id)
  await interrupt(job.id)
}

function resume() {
  for (const k of kinds) k.sweep()
  const { nodes, patch } = useReel.getState()
  for (const node of nodes) {
    const job = node.data.job
    const drop = () => patch(node.id, { job: null })
    const kind = job && kindOf(job.id)
    if (kind) kind.resume(node)
    else if (job?.id.startsWith(AGENT_JOB)) void (navigator.locks ? navigator.locks.request(`comfyreel-job-${job.id}`, { ifAvailable: true }, (lock) => { if (lock) drop() }) : drop())
    else if (job) void follow(node.id, job.id, job.result)
  }
}

export function startJobs(extra: JobKind[]): () => void {
  kinds = extra
  const stops = [
    onComfyEvent('progress', (d: { prompt_id?: string; value?: number; max?: number }) => {
      if (d?.prompt_id && d.max) useReel.getState().setProgress(d.prompt_id, Number(d.value) / Number(d.max))
    }),
    onComfyEvent('executing', (d: { prompt_id?: string; node?: string | null }) => {
      if (d?.prompt_id && d.node && sizes.has(d.prompt_id) && !loaders.get(d.prompt_id)?.has(d.node)) useExecuting.setState({ [d.prompt_id]: true })
    }),
    onComfyEvent('execution_cached', (d: { prompt_id: string; nodes: string[] }) => {
      if (sizes.has(d.prompt_id)) cached.set(d.prompt_id, d.nodes.length)
    }),
    onComfyEvent('progress_state', (d: { prompt_id: string; nodes: Record<string, { state: string }> }) => {
      const total = sizes.get(d.prompt_id)
      if (!total) return
      const done = Object.values(d.nodes).filter((n) => n.state === 'finished').length + (cached.get(d.prompt_id) ?? 0)
      usePrepared.setState({ [d.prompt_id]: Math.min(1, done / total) })
    }),
  ]
  resume()
  return () => {
    kinds = []
    for (const stop of stops) stop()
  }
}
