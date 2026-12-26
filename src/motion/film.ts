import { filmChanges, filmFrom, filmOutput, filmPrompt, type Film, type FilmChange, type FilmPayload } from '../actionkit/film'
import { fullLabel, isMediaKind } from '../actionkit/io'
import type { ActionInput, ActionValues } from '../actionkit/types'
import { carriesText, outKind } from '../actions/kinds'
import { assign, MEDIA } from '../actions/run'
import { currentOutput, isMotion, nodeById, upstream, type MotionNode, type NodePatch, type ReelNode } from '../canvas/store'
import type { Need } from '../generation/generate'
import type { Built } from '../generation/ops'
import { annotated, type FileRef } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import type { FilmFile } from './files'
import { takenText, type Taken } from './names'

export interface MotionFilm extends Film {
  home: string
  made: number
  transparent: boolean
  fps?: number
}

export type MotionData = {
  film?: MotionFilm
  sources?: Record<string, string>
  taken?: Record<string, Taken>
  files?: FilmFile[]
  asking?: string
}

export interface ReelPayload extends FilmPayload {
  video: FileRef | null
  width: number
  height: number
  fps: number
  transparent: boolean
}

export const filmOf = (p: ReelPayload, home: string): MotionFilm => ({
  ...filmFrom(p), home, made: Date.now(), transparent: p.transparent, fps: p.fps,
})

export const motionData = (): NodePatch => ({ op: { type: 'film' }, name: t('add.motion') })

export function motionNode(id: string): MotionNode | undefined {
  const node = nodeById(id)
  return isMotion(node) ? node : undefined
}

export function feeds(node: MotionNode): Record<string, ReelNode> {
  const { film, sources = {} } = node.data
  if (!film) return {}
  const ups = upstream(node.id).filter((n) => !carriesText(n) && currentOutput(n))
  const bound: Record<string, ReelNode> = {}
  for (const [key, id] of Object.entries(sources)) {
    const from = ups.find((n) => n.id === id)
    if (from) bound[key] = from
  }
  const free = ups.filter((n) => !Object.values(bound).includes(n))
  return assign(film, { media: Object.fromEntries(MEDIA.map((kind) => [kind, free.filter((n) => outKind(n) === kind)])), bound, texts: [] })
}

export const heldFile = (f: FilmFile) => annotated(f.src).replaceAll('\\', '/')

export function heldModels(node: MotionNode): Record<string, FilmFile> {
  const models = (node.data.files ?? []).filter((f) => f.kind === 'model')
  const fed = feeds(node)
  const inputs = node.data.film?.io.inputs.filter((it) => it.kind === 'model' && !fed[it.key]) ?? []
  const used = (f: FilmFile) => inputs.some((it) => it.default === heldFile(f))
  const free = models.filter((f) => !used(f))
  return Object.fromEntries(inputs.flatMap((it) => {
    const file = models.find((f) => heldFile(f) === it.default) ?? free.shift()
    return file ? [[it.key, file]] : []
  }))
}

export function ownValues(node: MotionNode): ActionValues {
  const values = { ...node.data.film?.values }
  for (const [key, from] of Object.entries(node.data.taken ?? {})) values[key] = takenText(node.id, from) ?? values[key]
  return values
}

export function shownFilm(node: MotionNode): MotionFilm | null {
  const { film } = node.data
  if (!film) return null
  const media = Object.entries(feeds(node)).map(([key, n]) => [key, fileOf(n)])
  const models = Object.entries(heldModels(node)).map(([key, f]) => [key, heldFile(f)])
  return { ...film, values: { ...ownValues(node), ...Object.fromEntries([...media, ...models]) } }
}

export const missingFiles = (film: Film): string[] =>
  film.io.inputs.filter((it) => it.required && isMediaKind(it.kind) && !film.values[it.key] && !it.default).map((it) => it.label)

export function filmNeed(node: MotionNode): Need | null {
  const film = shownFilm(node)
  if (!film) return 'prompt'
  return missingFiles(film).length ? 'media' : null
}

export async function filmBuilt(node: MotionNode): Promise<Built> {
  const film = shownFilm(node)
  if (!film) throw new Error(t('motion.empty'))
  return { graph: filmPrompt(film), result: filmOutput(film) }
}

export function filmKey(node: MotionNode): string {
  const film = shownFilm(node)
  return JSON.stringify([{}, film?.made, film ? filmChanges(film).map((c) => [c.key, c.value]) : []])
}

export function fileOf(node: ReelNode): string {
  const out = currentOutput(node)
  return out?.startsWith('/api/view?') ? annotated(out).replaceAll('\\', '/') : ''
}

export const stillAt = (node: ReelNode) => (isMotion(node) ? node.data.film?.poster : undefined)

export function fieldName(film: Film, { key }: Pick<ActionInput, 'key'>): string {
  const name = fullLabel(film.io.inputs.find((it) => it.key === key)!)
  const same = film.io.inputs.filter((it) => fullLabel(it).toLowerCase() === name.toLowerCase())
  return same.length > 1 ? key : name
}

export function setByUser(node: MotionNode): ActionValues {
  const { film } = node.data
  return film ? Object.fromEntries(filmChanges({ ...film, values: ownValues(node) }).map((c) => [fieldName(film, c), c.value])) : {}
}

export const byLabel = (changes: FilmChange[]) => Object.fromEntries(changes.map((c) => [c.label, c.value]))

export const frameCount = (film?: MotionFilm) => (film?.fps && film.duration ? Math.round(film.fps * film.duration) : 0)
