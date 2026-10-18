import { create } from 'zustand'

import type { Values } from '../charstudio/retouch'
import type { Attrs } from './characterAttrs'
import { call, readUserJson, send, writeUserJson } from '../platform/comfy/api'
import { shortId } from '../platform/id'
import type { SpeechSettings } from '../generation/settings'
import { migrate } from '../canvas/migrate'
import type { Project } from '../canvas/store'

export type SubjectKind = 'character' | 'scene' | 'prop' | 'effect' | 'other' | 'none'

export interface StateLook { image: string; sheets?: CharacterSheets; voice?: string; voiceStyle?: VoiceStyle; voiceDrafts?: VoiceDraft[] }

export interface SubjectState extends StateLook { id: string; name: string; created: number }

export interface Subject extends StateLook {
  id: string
  name: string
  kind: SubjectKind
  description: string
  created: number
  states?: SubjectState[]
  attrs?: Attrs
  folder?: string
  tags?: string[]
  angles?: string[]
  video?: string
  looks?: Record<string, Look>
  version?: number
  defaultState?: string
  fresh?: boolean
}

export interface Look {
  face: Values
  light: string
  makeup: Record<string, string>
  colors?: Record<string, string>
  strengths: Record<string, number>
  body: Values
  source?: string
  applied?: string
}

interface CharacterSheets { avatar?: string; turnaround?: string; expression?: string }

export interface VoiceDraft { audio: string; prompt: string; language: string; created: number }

export interface VoiceStyle { speed?: number; emotion?: string; intensity?: number; pitch?: number; stability?: number }

export function voiceTone({ speed, pitch, emotion, intensity, stability }: VoiceStyle = {}, clone: boolean): Partial<SpeechSettings> {
  return clone ? { speed, pitch, emotion, intensity, stability } : { speed, pitch }
}

export type Slot = 'avatar' | 'fullBody' | 'expression' | 'turnaround' | 'voice'

export interface SubjectLink { id: string; kind: SubjectKind; image: string; voice?: string; voiceStyle?: VoiceStyle; version?: number; state?: string; slot?: Slot }

const linkFields = ({ id, kind, image, voice, voiceStyle, version, state, slot }: SubjectLink): SubjectLink => ({ id, kind, image, voice, voiceStyle, version, state, slot })

export function subjectLink(s: Subject, state: string | null = s.defaultState ?? null, slot?: Slot): SubjectLink {
  const { image, voice, voiceStyle } = stateOf(s, state)
  return linkFields({ id: s.id, kind: s.kind, image, voice, voiceStyle, version: s.version, state: state ?? undefined, slot })
}

export const linkStale = (link: SubjectLink, s: Subject) => JSON.stringify(subjectLink(s, link.state ?? null, link.slot)) !== JSON.stringify(linkFields(link))

export const slotUrl = (look: StateLook, slot: Slot) => (slot === 'fullBody' ? look.image : slot === 'voice' ? undefined : look.sheets?.[slot])

export interface CastVoice { voice?: string; voiceRef?: string; tone: Partial<SpeechSettings> }

export function castVoice(own: { voice?: string; voiceRef?: string }, link: SubjectLink | undefined, voices: Voice[]): CastVoice {
  if (own.voiceRef || own.voice) return { voice: own.voice, voiceRef: own.voiceRef, tone: {} }
  if (!link?.voice) return { tone: {} }
  const clone = voices.find((v) => v.id === link.voice)
  return clone ? { voiceRef: clone.audio, tone: voiceTone(link.voiceStyle, true) } : { voice: link.voice, tone: voiceTone(link.voiceStyle, false) }
}

const SUBJECTS = 'comfyreel/subjects.json'

export const useLibrary = create<{ subjects: Subject[] }>(() => ({ subjects: [] }))

const KINDS: SubjectKind[] = ['character', 'scene', 'prop', 'effect', 'other', 'none']

const named = <T extends { id?: unknown; name?: unknown }>(x: T, i: number) => ({
  ...x,
  id: typeof x.id === 'string' && x.id ? x.id : `s${i}`,
  name: typeof x.name === 'string' ? x.name : '',
})

function subjectOf(raw: Partial<Subject>, i: number): Subject {
  const s = named(raw, i)
  return {
    ...s,
    image: typeof s.image === 'string' ? s.image : '',
    kind: KINDS.includes(s.kind!) ? s.kind! : 'other',
    description: typeof s.description === 'string' ? s.description : '',
    created: typeof s.created === 'number' ? s.created : 0,
    ...(s.states && {
      states: Array.isArray(s.states)
        ? s.states.filter((x) => x && typeof x === 'object').map((x, j) => ({ ...named(x, j), image: typeof x.image === 'string' ? x.image : '', created: x.created ?? 0 }))
        : [],
    }),
  }
}

export async function loadSubjects() {
  const raw = await readUserJson<unknown>(SUBJECTS, [])
  const list = Array.isArray(raw) ? raw.filter((s): s is Partial<Subject> => !!s && typeof s === 'object') : []
  useLibrary.setState({ subjects: list.map(subjectOf) })
}

async function saveSubjects(subjects: Subject[]) {
  useLibrary.setState({ subjects })
  await writeUserJson(SUBJECTS, subjects)
}

export async function addSubject(part: Omit<Subject, 'id' | 'created'>): Promise<string> {
  await loadSubjects()
  const id = shortId()
  await saveSubjects([{ ...part, id, created: Date.now() }, ...useLibrary.getState().subjects])
  return id
}

export const removeSubject = (id: string) => removeSubjects([id])

export async function updateSubjects(ids: string[], fn: (s: Subject) => Subject) {
  await loadSubjects()
  await saveSubjects(useLibrary.getState().subjects.map((s) => (ids.includes(s.id) ? fn(s) : s)))
}

export const updateSubject = (id: string, fn: (s: Subject) => Subject) => updateSubjects([id], fn)

export async function removeSubjects(ids: string[]) {
  await saveSubjects(useLibrary.getState().subjects.filter((s) => !ids.includes(s.id)))
}

export const newState = (name: string, { image, sheets, voice, voiceStyle, voiceDrafts }: StateLook): SubjectState =>
  structuredClone({ id: shortId(), name, image, sheets, voice, voiceStyle, voiceDrafts, created: Date.now() })

export const stateOf = (s: Subject, state: string | null): StateLook => s.states?.find((x) => x.id === state) ?? s

export const stateImage = (s: Subject, state: string | null) => stateOf(s, state).image

export const defaultImage = (s: Subject) => stateImage(s, s.defaultState ?? null)

export const patchState = (id: string, state: string | null, fn: (x: StateLook) => Partial<StateLook>) => updateSubject(id, (s) => (
  s.states?.some((x) => x.id === state) ? { ...s, states: s.states.map((x) => (x.id === state ? { ...x, ...fn(x) } : x)) } : { ...s, ...fn(s) }
))

export const bindVoice = (id: string, state: string | null, voice: string | undefined) => patchState(id, state, () => ({ voice }))

export interface Voice { id: string; name: string; audio: string; lang?: string; gender?: string; desc?: string; designed?: boolean }

const VOICES = 'comfyreel/voices.json'

export const useVoices = create<{ voices: Voice[] }>(() => ({ voices: [] }))

export async function loadVoices() {
  useVoices.setState({ voices: await readUserJson<Voice[]>(VOICES, []) })
}

export async function addVoice(name: string, audio: string, meta?: Omit<Voice, 'id' | 'name' | 'audio'>): Promise<string> {
  await loadVoices()
  const id = shortId()
  const voices = [{ id, name, audio, ...meta }, ...useVoices.getState().voices]
  useVoices.setState({ voices })
  await writeUserJson(VOICES, voices)
  return id
}

export async function removeVoice(id: string) {
  const voices = useVoices.getState().voices.filter((v) => v.id !== id)
  useVoices.setState({ voices })
  await writeUserJson(VOICES, voices)
}

export interface HistoryEntry { src: string; kind: 'image' | 'video' | 'audio'; name: string; prompt: string; project: string; node: string; created: number; rating?: number; removed?: boolean }

const HISTORY = 'comfyreel/history.json'
const HISTORY_MAX = 3000

export const useHistory = create<{ entries: HistoryEntry[] }>(() => ({ entries: [] }))

const shown = (entries: HistoryEntry[]) => entries.filter((e) => !e.removed)

export async function loadHistory() {
  useHistory.setState({ entries: shown(await readUserJson<HistoryEntry[]>(HISTORY, [])) })
}

let historyWrite = Promise.resolve()

function editHistory(fn: (entries: HistoryEntry[]) => HistoryEntry[]) {
  historyWrite = historyWrite.then(async () => {
    const old = await readUserJson<HistoryEntry[]>(HISTORY, [])
    const entries = fn(old)
    if (entries === old) return
    useHistory.setState({ entries: shown(entries) })
    await writeUserJson(HISTORY, entries)
  }).catch(() => { })
}

export const recordHistory = (items: HistoryEntry[]) => editHistory((entries) => [...items, ...entries].slice(0, HISTORY_MAX))

export const backfillHistory = (items: HistoryEntry[]) => editHistory((entries) => {
  const fresh = items.filter((i) => !entries.some((e) => e.src === i.src))
  return fresh.length ? [...entries, ...fresh].slice(0, HISTORY_MAX) : entries
})

export const removeHistory = (srcs: string[]) => editHistory((entries) => entries.map((e) => (srcs.includes(e.src) ? { ...e, removed: true } : e)))

export const rateHistory = (srcs: string[], rating: number) => editHistory((entries) => entries.map((e) => (srcs.includes(e.src) ? { ...e, rating } : e)))

export interface VersionEntry { id: string; created: number; nodes: number; label: string }

const versions = (project: string, rest = '') => `/comfyreel/projects/${encodeURIComponent(project)}/versions${rest}`

export const listVersions = async (project: string) => (await call<{ versions: VersionEntry[] }>(versions(project)))?.versions ?? []

export const saveVersion = (project: string, data: Project, label: string) => call<VersionEntry>(versions(project), send('POST', { project: data, label }))

export async function loadVersion(project: string, id: string) {
  const raw = await call<unknown>(versions(project, `/${encodeURIComponent(id)}`))
  return raw === null ? null : migrate(raw)
}

export const deleteVersion = (project: string, id: string) => call(versions(project, `/${encodeURIComponent(id)}`), { method: 'DELETE' })
