import { api, call, send } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { migrate, SCHEMA } from './migrate'
import type { Project } from './store'

export const NAME_MAX = 20
export const CANVAS_NAME_MAX = 120

export interface ProjectEntry { id: string; name: string; updated: number; created: number; cover: string; rev: number; trashed?: number; customCover?: boolean }

export class SaveConflict extends Error {}

const url = (id: string, rest = '') => `/comfyreel/projects/${encodeURIComponent(id)}${rest}`

export async function loadProject(id: string): Promise<Project | null> {
  const raw = await call<unknown>(url(id))
  return raw === null ? null : migrate(raw)
}

const mediaOf = (project: Project, kind: string) => project.nodes.flatMap((n) => (n.type === kind ? n.data.outputs : []))

export async function projectImages(id: string): Promise<string[]> {
  const project = await loadProject(id)
  return project ? [...new Set(mediaOf(project, 'image'))].reverse() : []
}

const edit = (id: string, fields: { name?: string; cover?: string | null; trashed?: boolean }) => call<ProjectEntry>(url(id), send('PATCH', fields))

export const setCover = (id: string, cover: string | null) => edit(id, { cover })

export async function saveProject(id: string, project: Project, base: number): Promise<number> {
  const res = await api(url(id), send('PUT', { project: { ...project, schema: Math.max(SCHEMA, project.schema ?? 0) }, base }))
  if (res.status === 409) throw new SaveConflict(`project ${id} was changed elsewhere`)
  if (!res.ok) throw new Error(`save ${id} failed: ${res.status}`)
  return ((await res.json()) as ProjectEntry).rev
}

const entries = async (trashed: boolean) => (await call<{ projects: ProjectEntry[] }>(`/comfyreel/projects${trashed ? '?trashed=1' : ''}`))?.projects ?? []

export const listProjects = () => entries(false)

export async function nextCanvasName() {
  const [head, tail] = t('project.numbered').split('{0}').map((s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const numbered = new RegExp(`^${head}\\s*(\\d+)\\s*${tail}$`)
  const max = Math.max(0, ...(await listProjects()).map((p) => Number(numbered.exec(p.name)?.[1] ?? 0)))
  return t('project.numbered', max + 1)
}

export const TRASH_DAYS = 30

export async function listTrash() {
  const list = await entries(true)
  const expired = list.filter((e) => Date.now() - e.trashed! > TRASH_DAYS * 86400000)
  for (const e of expired) await call(url(e.id), { method: 'DELETE' })
  return list.filter((e) => !expired.includes(e))
}

export const trashProject = (id: string) => edit(id, { trashed: true })

export const restoreProject = (id: string) => edit(id, { trashed: false })

export const projectChannel = (id: string) => new BroadcastChannel(`comfyreel-project-${id}`)

export function announce(id: string, rev: number) {
  const channel = projectChannel(id)
  channel.postMessage({ rev })
  channel.close()
}

export async function renameProject(id: string, name: string) {
  const entry = await edit(id, { name })
  if (entry) announce(id, entry.rev)
}

export async function cloneName(name: string): Promise<string> {
  const used = new Set((await listProjects()).map((p) => p.name))
  let n = 1
  while (used.has(`${name}${t('node.copySuffix')}${n}`)) n++
  return `${name}${t('node.copySuffix')}${n}`
}

export async function duplicateProject(id: string, name: (original: string) => string | Promise<string>): Promise<{ id: string; name: string } | null> {
  const project = await loadProject(id)
  if (!project) return null
  const named = await name(project.name)
  const copy = await call<ProjectEntry>(url(id, '/duplicate'), send('POST', { name: named }))
  return copy && { id: copy.id, name: named }
}

function projectUrl(id: string | null, start?: string) {
  const url = new URL(location.href)
  if (id) url.searchParams.set('project', id)
  else url.searchParams.delete('project')
  if (start) url.searchParams.set('start', start)
  else url.searchParams.delete('start')
  return url
}

export const openProject = (id: string | null, start?: string) => location.assign(projectUrl(id, start))

export const openProjectTab = (id: string) => window.open(projectUrl(id), '_blank')
