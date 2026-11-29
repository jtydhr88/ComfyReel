import type { PromptGraph } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { outputOf, type Marker, type Markers } from './customMarkers'

export type Link = [string, number]

/** What a tool needs from a custom workflow beyond its feature's required markers:
 * a marker, `!marker` (the workflow must not have it), `sampler` (KSampler -> VAEDecode -> @save), `batch` (several results),
 * `fanout` (one result per prompt) or `videoOut` (@save takes a video input). */
export type Need = Marker | `!${Marker}` | 'sampler' | 'batch' | 'fanout' | 'videoOut'

const isLink = (v: unknown): v is Link => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number'

const SEEDS = ['seed', 'noise_seed']
const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

function downstream(g: PromptGraph, from: string): Set<string> {
  const found = new Set([from])
  for (let grew = true; grew;) {
    grew = false
    for (const [id, node] of Object.entries(g)) {
      if (found.has(id) || !Object.values(node.inputs).some((v) => isLink(v) && found.has(v[0]))) continue
      found.add(id)
      grew = true
    }
  }
  return found
}

export function samplerOf(g: PromptGraph, result: string): string | null {
  const images = g[result]?.inputs.images
  const decode = isLink(images) ? g[images[0]] : undefined
  const samples = decode?.class_type === 'VAEDecode' ? decode.inputs.samples : undefined
  return isLink(samples) && g[samples[0]]?.class_type === 'KSampler' ? samples[0] : null
}

function canFanOut(g: PromptGraph, markers: Markers): boolean {
  const result = outputOf(g, markers)
  const images = result ? g[result].inputs.images : undefined
  return !!markers.prompt && isLink(images) && downstream(g, markers.prompt).has(images[0])
}

const batchable = (g: PromptGraph, markers: Markers) => !!markers.count || (!!markers.size && typeof g[markers.size].inputs.batch_size === 'number')

function met(g: PromptGraph, markers: Markers, need: Need): boolean {
  if (need.startsWith('!')) return !markers[need.slice(1) as Marker]
  if (need === 'size') return !!markers.size || (!!markers.width && !!markers.height)
  if (need === 'sampler') return !!samplerOf(g, outputOf(g, markers) ?? '')
  if (need === 'batch') return batchable(g, markers) || canFanOut(g, markers)
  if (need === 'fanout') return canFanOut(g, markers)
  if (need === 'videoOut') return isLink(g[outputOf(g, markers) ?? '']?.inputs.video)
  return !!markers[need as Marker]
}

export const missingNeeds = (g: PromptGraph, markers: Markers, needs: Need[]) => [...new Set(needs)].filter((n) => !met(g, markers, n))

export function needText(need: Need): string {
  if (need.startsWith('!')) return t('customWorkflows.need.extra', `@${need.slice(1)}`)
  if (['sampler', 'batch', 'fanout', 'videoOut'].includes(need)) return t(`customWorkflows.need.${need}`)
  return t('customWorkflows.need.marker', need === 'size' ? '@size' : `@${need}`)
}

/** Points the given nodes' links to `from` (output 0) at `to` instead. */
export function rewire(g: PromptGraph, nodes: Iterable<string>, from: string, to: Link) {
  for (const id of nodes) {
    const inputs = g[id]?.inputs ?? {}
    for (const [k, v] of Object.entries(inputs)) if (isLink(v) && v[0] === from && v[1] === 0) inputs[k] = to
  }
}

/** Gives the result one image per text: copies every node that depends on `from` (and the seed nodes they use) once per extra text. */
export function fanOut(g: PromptGraph, from: string, result: string, texts: string[], setText: (node: PromptGraph[string], text: string) => void) {
  const down = downstream(g, from)
  down.delete(result)
  const seeds = Object.keys(g).filter((id) => !down.has(id) && SEEDS.some((k) => typeof g[id].inputs[k] === 'number')
    && [...down].some((d) => Object.values(g[d].inputs).some((v) => isLink(v) && v[0] === id)))
  const group = new Set([...down, ...seeds])
  const first = g[result].inputs.images as Link
  setText(g[from], texts[0])
  const images: Link[] = [first]
  texts.slice(1).forEach((text, i) => {
    const tag = `fo${i + 1}_`
    const rename = (v: unknown) => (isLink(v) && group.has(v[0]) ? [`${tag}${v[0]}`, v[1]] : v)
    for (const id of group) {
      const inputs = Object.fromEntries(Object.entries(g[id].inputs).map(([k, v]) => [k, SEEDS.includes(k) && typeof v === 'number' ? randomSeed() : rename(v)]))
      g[`${tag}${id}`] = { class_type: g[id].class_type, inputs }
    }
    setText(g[`${tag}${from}`], text)
    images.push(rename(first) as Link)
  })
  let batch = first
  images.slice(1).forEach((image, i) => {
    g[`fb${i + 1}`] = { class_type: 'ImageBatch', inputs: { image1: batch, image2: image } }
    batch = [`fb${i + 1}`, 0]
  })
  g[result].inputs.images = batch
}
