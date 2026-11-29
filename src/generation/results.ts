import { isMediaOut, outKind } from '../actions/kinds'
import { isTemp, readResults, type ResultFile } from '../actionkit/results'
import type { OutputKind } from '../actionkit/types'
import { useReel, type Job, type ReelNode } from '../canvas/store'
import { recordHistory } from '../library/library'
import { uploadFile, viewUrl } from '../platform/comfy/api'
import { waitForFiles, waitForOutput, type QueueState } from '../platform/comfy/queue'

type Extra = Partial<Record<OutputKind, string[]>>

function collected(output: unknown, kind: OutputKind): (ResultFile | string)[] {
  const { files, texts } = readResults(output, kind)
  return kind === 'text' ? texts : files
}

async function lasting(item: ResultFile | string): Promise<string> {
  if (typeof item === 'string') return item
  if (!isTemp(item)) return viewUrl(item)
  const res = await fetch(viewUrl(item))
  if (!res.ok) throw new Error(`${item.filename}: ${res.status}`)
  return uploadFile(await res.blob(), item.filename)
}

export async function jobFiles(job: Job | null | undefined, promptId: string, result: string, watch: (queue: QueueState) => boolean, alive: () => boolean) {
  const wanted = job?.outputs ?? []
  if (!wanted.length) return { files: await waitForFiles(promptId, result, watch, alive), extra: null }
  const pick = (outputs: Record<string, unknown>) => (collected(outputs[wanted[0].node], wanted[0].kind).length ? wanted.map((o) => collected(outputs[o.node], o.kind)) : null)
  const found = await Promise.all((await waitForOutput(promptId, pick, watch, alive)).map((list) => Promise.all(list.map(lasting))))
  const extra: Extra | null = wanted.length > 1 ? Object.fromEntries(wanted.slice(1).map((o, i) => [o.kind, found[i + 1]])) : null
  return { files: found[0], extra }
}

export const withExtras = (node: ReelNode, files: string[], extra: Extra | null) =>
  (extra ? { extras: { ...node.data.extras, ...Object.fromEntries(files.map((file) => [file, extra])) } } : {})

export function remember(owner: ReelNode, files: string[]) {
  const kind = outKind(owner)
  if (!isMediaOut(kind)) return
  const { id: project } = useReel.getState()
  recordHistory(files.map((src) => ({ src, kind, name: owner.data.name, prompt: owner.data.prompt, project, node: owner.id, created: Date.now() })))
}
