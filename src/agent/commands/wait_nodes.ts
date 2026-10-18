import { nodeById, useReel, type ReelNode } from '../../canvas/store'
import { nodeOf, TEXT_LIMIT, type Args } from '../command'

const POLL_MS = 1000

function status(n: ReelNode | undefined) {
  if (!n) return { status: 'missing' }
  if (n.data.job) return { id: n.id, status: 'running', progress: useReel.getState().progress[n.data.job.id] }
  if (n.data.error) return { id: n.id, status: 'error', error: n.data.error }
  if (n.type === 'text') return { id: n.id, status: 'done', text: n.data.text.slice(0, TEXT_LIMIT) }
  if (n.type === 'script') return { id: n.id, status: n.data.script ? 'done' : 'idle', shots: n.data.script?.shots.length }
  return { id: n.id, status: n.data.outputs.length ? 'done' : 'idle', outputs: n.data.outputs.slice(0, 4) }
}

export default async (args: Args) => {
  const ids: string[] = (args.ids ?? []).map((id: string) => nodeOf(id).id)
  const deadline = Date.now() + (Number(args.timeout_s) || 170) * 1000
  const busy = () => ids.some((id) => nodeById(id)?.data.job)
  while (busy() && Date.now() < deadline) await new Promise((r) => setTimeout(r, POLL_MS))
  return { status: busy() ? 'running' : 'done', nodes: ids.map((id) => status(nodeById(id))) }
}
