import { api, call, deleteUserFile, send } from '../platform/comfy/api'
import { shortId } from '../platform/id'
import { emptySpec, type Spec } from './spec'

const DIR = 'comfyreel/studios'

export const NAME_MAX = 128
export const RATIOS = ['16:9', '9:16', '4:3', '3:4', '21:9', '1:1']

export interface StudioMeta { id: string; name: string; cover: string; created: number; updated: number }
export interface Message { role: 'user' | 'assistant' | 'error'; text: string; images?: string[] }
export interface StudioSettings { aspect: string; duration: number | 'auto' }

interface StudioConfig {
  version: 1
  settings: StudioSettings
  spec: Spec | null
  messages: Message[]
  pending?: string
}

export interface Studio { meta: StudioMeta; config: StudioConfig }

export const studioPath = (id: string, rest = '') => `/comfyreel/studios/${encodeURIComponent(id)}${rest}`
const assetDir =(id: string) => `${DIR}/${id}`
export const assetPath = (id: string, name: string) => `${assetDir(id)}/${name}`

export const listStudios = async () => (await call<{ studios: StudioMeta[] }>('/comfyreel/studios'))?.studios ?? []

export async function loadStudio(id: string): Promise<Studio | null> {
  const raw = await call<{ meta?: Partial<StudioMeta>; config?: Partial<StudioConfig> }>(studioPath(id))
  if (!raw) return null
  const meta = { ...raw.meta, id }
  const name = typeof meta.name === 'string' ? meta.name : ''
  const config = raw.config ?? {}
  const settings: Partial<StudioSettings> = config.settings ?? {}
  const spec = config.spec && typeof config.spec === 'object' ? { ...emptySpec(name), ...config.spec } : null
  return {
    meta: { cover: '', created: 0, updated: 0, ...meta, name },
    config: {
      ...config,
      version: 1,
      settings: { aspect: RATIOS.includes(settings.aspect ?? '') ? settings.aspect! : RATIOS[0], duration: typeof settings.duration === 'number' ? settings.duration : 'auto' },
      spec,
      messages: Array.isArray(config.messages) ? config.messages : [],
    },
  }
}

export async function saveStudio(studio: Studio) {
  return (await call<StudioMeta>(studioPath(studio.meta.id), send('PUT', studio)))!
}

export async function createStudio(name: string, settings: StudioSettings, pending?: string): Promise<string> {
  const id = shortId() + shortId()
  const now = Date.now()
  await saveStudio({ meta: { id, name, cover: '', created: now, updated: now }, config: { version: 1, settings, spec: null, messages: [], ...(pending ? { pending } : {}) } })
  return id
}

export async function renameStudio(id: string, name: string) {
  const studio = await loadStudio(id)
  if (studio) await saveStudio({ ...studio, meta: { ...studio.meta, name } })
}

export async function duplicateStudio(id: string, suffix: string) {
  const studio = await loadStudio(id)
  if (!studio) return
  const copy = shortId() + shortId()
  const now = Date.now()
  await saveStudio({ meta: { ...studio.meta, id: copy, name: `${studio.meta.name} ${suffix}`.slice(0, NAME_MAX), created: now, updated: now }, config: { ...studio.config, messages: [] } })
}

export async function deleteStudio(id: string) {
  await call(studioPath(id), { method: 'DELETE' })
  const res = await api(`/userdata?dir=${encodeURIComponent(assetDir(id))}`)
  const assets: string[] = res.ok ? await res.json() : []
  for (const name of assets) await deleteUserFile(assetPath(id, name))
}

export async function writeAsset(path: string, data: Blob) {
  const res = await api(`/userdata/${encodeURIComponent(path)}?overwrite=true&full_info=false`, { method: 'POST', body: data })
  if (!res.ok) throw new Error(`save ${path} failed: ${res.status}`)
  return `/api/userdata/${encodeURIComponent(path)}`
}

export function studioHref(id: string | null) {
  const url = new URL(location.href)
  url.search = ''
  if (id) url.searchParams.set('studio', id)
  else url.searchParams.set('view', 'studio')
  return url.toString()
}
