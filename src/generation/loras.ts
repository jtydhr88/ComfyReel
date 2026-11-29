import { create } from 'zustand'

import { api, type PromptGraph } from '../platform/comfy/api'
import { useInstances } from '../platform/comfy/instances'
import { targetHosts } from '../platform/comfy/queue'
import { readPref, writePref } from '../platform/comfy/userStore'
import type { Material } from './materials'

/** A LoRA file and the model family it was trained for, read from its metadata; null when it says nothing. */
export interface LoraEntry { name: string; family: string | null }
export interface LoraPick { name: string; strength: number }

export const DEFAULT_LORA_STRENGTH = 1

const FAVORITES = 'lora-favorites'
const LOCAL = 'local'
const LOADER = 'LoraLoaderModelOnly'

const ARCHITECTURES: [RegExp, string][] = [
  [/flux[-_.]?3/i, 'flux3-klein'], [/flux[-_.]?2[-_.]?klein/i, 'flux2-klein'], [/z[-_.]?image/i, 'z-image'],
  [/qwen[-_.]?image[-_.]?2(?![0-9])/i, 'qwen-image-2.1'], [/qwen[-_.]?image/i, 'qwen-image'],
  [/minimax[-_ ]?h3/i, 'minimax-h3'], [/ltx[-_.]?(video[-_.]?)?2/i, 'ltx-2'], [/wan[-_.]?2/i, 'wan'],
]
const NAMES: [RegExp, string][] = [
  [/qwen[-_ ]?image[-_ ]?2\.1/i, 'qwen-image-2.1'], [/qwen/i, 'qwen-image'], [/z[-_ ]?image/i, 'z-image'],
  [/minimax[-_ ]?h3/i, 'minimax-h3'], [/ltx[-_.]?2/i, 'ltx-2'], [/wan[-_.]?2|lightx2v/i, 'wan'], [/flux[-_.]?2[-_.]?klein/i, 'flux2-klein'],
]
/** Families that are versions of one model line: a LoRA of another version may still work and is listed next to the exact matches. */
const LINES: Record<string, string> = { 'qwen-image-2.1': 'qwen-image', 'qwen-image': 'qwen-image', 'flux2-klein': 'flux-klein', 'flux3-klein': 'flux-klein' }
const lineOf = (family: string) => LINES[family] ?? family

/** The family a LoRA belongs to: from the architecture or base model its metadata names, else from a name that spells out the model, else unknown. */
export function familyFrom(meta: Record<string, unknown>, name: string): string | null {
  const arch = ['modelspec.architecture', 'ss_base_model_version', 'ss_sd_model_name', 'base_model'].map((k) => (typeof meta[k] === 'string' ? meta[k] : '')).join(' ').trim()
  if (arch) return ARCHITECTURES.find(([re]) => re.test(arch))?.[1] ?? 'other'
  return NAMES.find(([re]) => re.test(name))?.[1] ?? null
}

export type Fit = 'model' | 'line' | 'other'

/** How a LoRA of `family` fits a model that takes `want`: made for it, made for another version of the same model, or for something else (or unknown). */
export function fitOf(family: string | null, want: string): Fit {
  if (!family) return 'other'
  if (family === want) return 'model'
  return lineOf(family) === lineOf(want) ? 'line' : 'other'
}

/** `unreachable`: the machines that did not answer the last listing; their LoRAs are missing from `all` until they do. */
export const useLoras = create<{ all: LoraEntry[] | null; favorites: string[]; unreachable: string[] }>(() => ({ all: null, favorites: [], unreachable: [] }))

interface Listed { name: string; meta: Record<string, unknown> | null }

/** A machine's LoRAs with the metadata fields that name their base model (the server reads each file once per version); null when it cannot be reached. */
async function listOn(host: string): Promise<Listed[] | null> {
  const res = await api(host === LOCAL ? '/comfyreel/loras' : `/comfyreel/remote/loras/${host}`).catch(() => null)
  if (!res || res.status >= 500) return null
  const list: unknown = res.ok ? await res.json().catch(() => []) : []
  return Array.isArray(list) ? list : []
}

let loading: Promise<void> | null = null
let watched = false

/** Lists again when an instance goes on- or offline. */
function watchInstances() {
  if (watched) return
  watched = true
  let online = ''
  useInstances.subscribe(({ statuses }) => {
    const now = Object.values(statuses).map((s) => `${s.id}:${s.online}`).sort().join()
    if (online && now !== online) void reloadLoras()
    online = now
  })
}

/** The LoRAs of every machine jobs can run on, each with its family; loaded once, again while a machine did not answer. */
export function loadLoras(): Promise<void> {
  watchInstances()
  loading ??= (async () => {
    const hosts = targetHosts()
    const [lists, favorites] = await Promise.all([Promise.all(hosts.map(listOn)), readPref<string[]>(FAVORITES, [])])
    const all = new Map<string, LoraEntry>()
    for (const { name, meta } of lists.flatMap((l) => l ?? [])) {
      const key = name.replaceAll('\\', '/')
      if (!all.has(key)) all.set(key, { name, family: familyFrom(meta ?? {}, name) })
    }
    const unreachable = hosts.filter((_, i) => !lists[i])
    // a machine that stopped answering keeps its LoRAs listed from before, under the note that it cannot be reached
    if (unreachable.length) for (const entry of useLoras.getState().all ?? []) if (!all.has(entry.name.replaceAll('\\', '/'))) all.set(entry.name.replaceAll('\\', '/'), entry)
    useLoras.setState({ all: [...all.values()].sort((a, b) => a.name.localeCompare(b.name)), favorites, unreachable })
    if (unreachable.length) loading = null
  })().catch((e) => { loading = null; throw e })
  return loading
}

export function reloadLoras(): Promise<void> {
  loading = null
  return loadLoras()
}

export function toggleLoraFavorite(name: string) {
  const { favorites } = useLoras.getState()
  const next = favorites.includes(name) ? favorites.filter((n) => n !== name) : [name, ...favorites]
  useLoras.setState({ favorites: next })
  void writePref(FAVORITES, next)
}

export const loraLabel = (name: string) => name.split(/[\\/]/).pop()!.replace(/\.safetensors$/, '')

/** The LoRAs a generation uses: the one bound to the node's style (when it was made for this model), then the node's own. */
export function stackLoras(style: Material | undefined, own: LoraPick[] | undefined, model: string): LoraPick[] {
  const bound = style?.lora && (!style.base || style.base === model) ? [{ name: style.lora, strength: style.strength ?? DEFAULT_LORA_STRENGTH }] : []
  return [...bound, ...(own ?? [])]
}

type Link = [string, number]
const isLink = (v: unknown): v is Link => Array.isArray(v) && typeof v[0] === 'string'

/** The node at the top of the MODEL chain that feeds the sampler: the model loader. */
function modelLoader(graph: PromptGraph): string | null {
  const start = Object.values(graph).find((n) => n.class_type === 'KSampler') ?? Object.values(graph).find((n) => isLink(n.inputs.model))
  const first = start?.inputs.model
  if (!isLink(first)) return null
  let link = first
  while (graph[link[0]] && isLink(graph[link[0]].inputs.model)) link = graph[link[0]].inputs.model as Link
  return graph[link[0]] ? link[0] : null
}

/** Puts the LoRAs between the loader's MODEL output and every input it fed (model, or a switch's on_true / on_false). */
function chainAfter(graph: PromptGraph, loras: LoraPick[], loader: string, tag: string) {
  const fed = Object.values(graph).flatMap((n) => Object.keys(n.inputs).filter((k) => {
    const v = n.inputs[k]
    return isLink(v) && v[0] === loader && v[1] === 0
  }).map((k) => [n, k] as const))
  let model: Link = [loader, 0]
  loras.forEach(({ name, strength }, i) => {
    graph[`cr_lora${tag}${i}`] = { class_type: LOADER, inputs: { model, lora_name: name, strength_model: strength } }
    model = [`cr_lora${tag}${i}`, 0]
  })
  for (const [n, k] of fed) n.inputs[k] = model
}

/** Chains LoRAs as LoraLoaderModelOnly after the model loader (`unet` when the workflow marks it, else the top of the sampler's model chain). */
export function chainLoras(graph: PromptGraph, loras: LoraPick[], unet?: string): PromptGraph {
  const loader = unet ?? modelLoader(graph)
  if (loras.length && loader) chainAfter(graph, loras, loader, '')
  return graph
}

/** Chains LoRAs after every UNETLoader of a model file `isModel` accepts: a video workflow loads its model once per stage it runs. */
export function chainLorasOn(graph: PromptGraph, loras: LoraPick[], isModel: (file: string) => boolean): PromptGraph {
  if (!loras.length) return graph
  const loaders = Object.keys(graph).filter((id) => graph[id].class_type === 'UNETLoader' && isModel(String(graph[id].inputs.unet_name)))
  loaders.forEach((id, j) => chainAfter(graph, loras, id, j ? `${j}_` : ''))
  return graph
}
