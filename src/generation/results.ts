import { isMediaOut, outKind } from '../actions/kinds'
import type { OutputKind } from '../actionkit/types'
import { useReel, type Job, type ReelNode } from '../canvas/store'
import { recordHistory } from '../library/library'
import { waitForFiles, waitForResults, type QueueState } from '../platform/comfy/queue'

type Extra = Partial<Record<OutputKind, string[]>>

export async function jobFiles(job: Job | null | undefined, promptId: string, result: string, watch: (queue: QueueState) => boolean, alive: () => boolean) {
  const wanted = job?.outputs ?? []
  if (!wanted.length) return { files: await waitForFiles(promptId, result, watch, alive), extra: null }
  const found = await waitForResults(promptId, wanted.map((o) => o.node), watch, alive)
  const extra: Extra | null = wanted.length > 1 ? Object.fromEntries(wanted.slice(1).map((o) => [o.kind, found[o.node]])) : null
  return { files: found[wanted[0].node], extra }
}

export const withExtras = (node: ReelNode, files: string[], extra: Extra | null) =>
  (extra ? { extras: { ...node.data.extras, ...Object.fromEntries(files.map((file) => [file, extra])) } } : {})

export function remember(owner: ReelNode, files: string[]) {
  const kind = outKind(owner)
  if (!isMediaOut(kind)) return
  const { id: project } = useReel.getState()
  recordHistory(files.map((src) => ({ src, kind, name: owner.data.name, prompt: owner.data.prompt, project, node: owner.id, created: Date.now() })))
}
