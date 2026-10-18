import { create } from 'zustand'

import { api, deleteUserFile, readUserJson, writeUserJson } from '../platform/comfy/api'
import { lang } from '../platform/i18n'
import { shortId } from '../platform/id'

export interface SkillFile { path: string; content: string }
export interface Skill { ref: string; id: string; builtin: boolean; folder: boolean; meta: Record<string, string>; body: string; files: SkillFile[] }

export const PRIMARY = 'SKILL.md'
export const LIMITS = { name: 24, description: 30, content: 20000, use_scenario: 200, how_to_use: 200, output: 200 }
export const MAX_FILES = 50
export const MAX_BYTES = 1048576
export const TYPES = ['image', 'video', 'audio', 'text'] as const
export type SkillType = (typeof TYPES)[number]
export const CATEGORIES = ['film', 'ads', 'drama', 'anime', 'mv', 'social', 'general'] as const

export interface SkillForm { name: string; description: string; use_scenario: string; how_to_use: string; output: string; type: SkillType }

const DIR = 'comfyreel/skills'
const FAVORITES = 'comfyreel/skill-favorites.json'
const FILES = import.meta.glob<string>('../../skills/*.md', { eager: true, query: '?raw', import: 'default' })

const unescape = (v: string) => v.replace(/\\(\\|n)/g, (_, c) => (c === 'n' ? '\n' : '\\'))
const escape = (v: string) => v.trim().replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n')

export function parseSkill(text: string): { meta: Record<string, string>; body: string } {
  const meta: Record<string, string> = {}
  const head = text.startsWith('---') ? text.indexOf('\n---', 3) : -1
  if (head < 0) return { meta, body: text.trim() }
  for (const line of text.slice(3, head).split('\n')) {
    const colon = line.indexOf(':')
    if (colon > 0) meta[line.slice(0, colon).trim()] = unescape(line.slice(colon + 1).trim())
  }
  return { meta, body: text.slice(text.indexOf('\n', head + 1) + 1).trim() }
}

function skillText(meta: Record<string, string>, body: string) {
  const head = Object.entries(meta).filter(([, v]) => v.trim()).map(([k, v]) => `${k}: ${escape(v)}`)
  return `---\n${head.join('\n')}\n---\n\n${body.trim()}\n`
}

export const BUILTIN: Skill[] = Object.entries(FILES).map(([path, text]) => {
  const id = path.split('/').pop()!.replace('.md', '')
  return { ref: `builtin:${id}`, id, builtin: true, folder: false, files: [], ...parseSkill(text) }
})

export const field = (s: Skill, key: string) => (lang === 'zh' && s.meta[`${key}_zh`]) || s.meta[key] || ''
export const skillName = (s: Skill) => field(s, 'name') || s.id
export const skillDesc = (s: Skill) => field(s, 'description')
export const skillType = (s: Skill): SkillType => (TYPES as readonly string[]).includes(s.meta.type) ? s.meta.type as SkillType : 'image'
export const skillFiles = (s: Skill): SkillFile[] => [{ path: PRIMARY, content: s.body }, ...s.files]

export const formOf = (s: Skill | null): SkillForm => ({
  name: s ? skillName(s) : '',
  description: s ? skillDesc(s) : '',
  use_scenario: s ? field(s, 'use_scenario') : '',
  how_to_use: s ? field(s, 'how_to_use') : '',
  output: s ? field(s, 'output') : '',
  type: s ? skillType(s) : 'image',
})

export const metaForm = (meta: Record<string, string>): SkillForm => ({
  name: (meta.name ?? '').slice(0, LIMITS.name),
  description: (meta.description ?? '').slice(0, LIMITS.description),
  use_scenario: meta.use_scenario ?? '',
  how_to_use: meta.how_to_use ?? '',
  output: meta.output ?? '',
  type: (TYPES as readonly string[]).includes(meta.type) ? meta.type as SkillType : 'image',
})

export interface Draft { key: string; meta: Record<string, string>; files: SkillFile[] }
export interface EditTarget { skill: Skill | null; copy?: boolean; draft?: Draft }

interface SkillState { mine: Skill[]; favorites: string[]; saved: Record<string, string>; picked: string | null; library: boolean; detail: string | null; editing: EditTarget | null; intake: boolean }

export const useSkills = create<SkillState>(() => ({ mine: [], favorites: [], saved: {}, picked: null, library: false, detail: null, editing: null, intake: false }))

const allSkills = () => [...BUILTIN, ...useSkills.getState().mine]

export const findSkill = (ref: string) => allSkills().find((s) => s.ref === ref)

const userFile = (path: string) => `/userdata/${encodeURIComponent(`${DIR}/${path}`)}`

async function readText(path: string) {
  return (await api(userFile(path), { cache: 'no-store' })).text()
}

export async function loadSkills() {
  const res = await api(`/userdata?dir=${encodeURIComponent(DIR)}&recurse=true`, { cache: 'no-store' })
  const paths: string[] = res.ok ? (await res.json()).filter((p: string) => p.endsWith('.md')) : []
  const texts = new Map(await Promise.all(paths.map(async (p) => [p, await readText(p)] as const)))
  const mine: Skill[] = []
  for (const [path, text] of texts) {
    const parts = path.split('/')
    if (parts.length === 1) {
      const id = path.slice(0, -3)
      if (!texts.has(`${id}/${PRIMARY}`)) mine.push({ ref: `user:${id}`, id, builtin: false, folder: false, files: [], ...parseSkill(text) })
    } else if (parts.length === 2 && parts[1] === PRIMARY) {
      const id = parts[0]
      const files = [...texts].filter(([p]) => p.startsWith(`${id}/`) && p !== path).map(([p, content]) => ({ path: p.slice(id.length + 1), content }))
      mine.push({ ref: `user:${id}`, id, builtin: false, folder: true, files, ...parseSkill(text) })
    }
  }
  useSkills.setState({ mine, favorites: await readUserJson<string[]>(FAVORITES, []) })
}

export async function toggleSkillFavorite(ref: string) {
  const { favorites } = useSkills.getState()
  const next = favorites.includes(ref) ? favorites.filter((r) => r !== ref) : [...favorites, ref]
  useSkills.setState({ favorites: next })
  await writeUserJson(FAVORITES, next)
}

export const ROLE = 'director-role'

export const isRole = (s: Skill) => s.meta.kind === ROLE
export const isHidden = (s: Skill) => !!s.meta.kind

function newKey(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  return slug && !useSkills.getState().mine.some((s) => s.id === slug) ? slug : shortId()
}

async function write(path: string, text: string) {
  const res = await api(`${userFile(path)}?overwrite=true&full_info=false`, { method: 'POST', body: text })
  if (!res.ok) throw new Error(`save skill failed: ${res.status}`)
}

export async function saveSkill(id: string | null, name: string, description: string, body: string, kind = ''): Promise<string> {
  const key = id ?? newKey(name)
  await write(`${key}.md`, skillText({ name, description, kind }, body))
  await loadSkills()
  return `user:${key}`
}

export async function saveSkillFolder(id: string | null, form: SkillForm, files: SkillFile[]): Promise<string> {
  const key = id ?? newKey(form.name)
  const prev = id ? useSkills.getState().mine.find((s) => s.id === id) : undefined
  for (const f of files) await write(`${key}/${f.path}`, f.path === PRIMARY ? skillText({ ...prev?.meta, ...form }, f.content) : f.content)
  if (prev && !prev.folder) await deleteUserFile(`${DIR}/${key}.md`)
  for (const f of prev?.files ?? []) if (!files.some((x) => x.path === f.path)) await deleteUserFile(`${DIR}/${key}/${f.path}`)
  await loadSkills()
  return `user:${key}`
}

export async function deleteSkill(id: string) {
  const skill = useSkills.getState().mine.find((s) => s.id === id)
  const paths = skill?.folder ? skillFiles(skill).map((f) => `${id}/${f.path}`) : [`${id}.md`]
  for (const p of paths) await deleteUserFile(`${DIR}/${p}`)
  if (useSkills.getState().picked === `user:${id}`) useSkills.setState({ picked: null })
  if (useSkills.getState().favorites.includes(`user:${id}`)) await toggleSkillFavorite(`user:${id}`)
  await loadSkills()
}
