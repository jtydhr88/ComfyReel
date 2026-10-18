import { t } from '../i18n'
import { api, viewUrl, withModelPaths, type FileRef, type PromptGraph } from './api'
import { CLIENT_ID } from './ws'

const POLL_MS = 1500
const MAX_RETRY_MS = 15000

interface NodeError { class_type: string; errors: { message: string; details: string }[] }

function rejection(body: any, status: number): string {
  const node = Object.values<NodeError>(body?.node_errors ?? {}).find((n) => n.errors.length)
  if (node) {
    const { message, details } = node.errors[0]
    return `${node.class_type}: ${message}${details ? ` (${details.replace(/ not in \[.*$/s, '')})` : ''}`
  }
  const err = body?.error
  return err?.message ? `${err.message}${err.details ? `: ${err.details}` : ''}` : `queue failed: ${status}`
}

export async function queuePrompt(prompt: PromptGraph): Promise<string> {
  const res = await api('/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: withModelPaths(prompt), client_id: CLIENT_ID }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(rejection(body, res.status))
  return String(body.prompt_id)
}

export async function interrupt(promptId: string) {
  await api('/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ delete: [promptId] }) })
  await api('/interrupt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt_id: promptId }) })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface QueueState { running: string[]; pending: string[] }

async function poll(path: string): Promise<any> {
  for (let wait = POLL_MS; ; wait = Math.min(wait * 2, MAX_RETRY_MS)) {
    const res = await api(path).catch(() => null)
    if (res?.ok) {
      const body = await res.json().catch(() => null)
      if (body) return body
    } else if (res && res.status < 500) throw new Error(`${path} failed: ${res.status}`)
    await sleep(wait)
  }
}

async function queueState(): Promise<QueueState> {
  const q = await poll('/queue')
  const ids = (items: unknown[][]) => items.map((item) => String(item[1]))
  return { running: ids(q.queue_running), pending: ids([...q.queue_pending].sort((a, b) => a[0] - b[0])) }
}

async function waitForOutput<T>(promptId: string, node: string, pick: (out: Record<string, any>) => T | null, watch: (queue: QueueState) => boolean): Promise<T> {
  for (;;) {
    const queue = await queueState()
    if (!watch(queue)) throw new Error('cancelled')
    const hist = (await poll(`/history/${promptId}`))[promptId]
    if (hist) {
      const err = (hist.status?.messages ?? []).find((m: any) => m[0] === 'execution_error')
      if (err) throw new Error(String(err[1]?.exception_message ?? 'execution failed'))
      if (hist.status?.status_str === 'error') throw new Error('execution failed')
      const value = hist.outputs?.[node] ? pick(hist.outputs[node]) : null
      if (value !== null) return value
      if (hist.status?.completed) throw new Error('the workflow produced no output')
    } else if (!queue.running.includes(promptId) && !queue.pending.includes(promptId)) {
      throw new Error(t('job.lost'))
    }
    await sleep(POLL_MS)
  }
}

export function waitForFiles(promptId: string, node: string, watch: (queue: QueueState) => boolean = () => true): Promise<string[]> {
  return waitForOutput(promptId, node, (out) => {
    const items: FileRef[] = [...(out.images ?? []), ...(out.videos ?? []), ...(out.gifs ?? []), ...(out.audio ?? []), ...(out['3d'] ?? [])]
    return items.length ? items.map(viewUrl) : null
  }, watch)
}

export function waitForText(promptId: string, node: string): Promise<string> {
  return waitForOutput(promptId, node, (out) => out.text?.[0] ?? null, () => true)
}
