import { create } from 'zustand'

import { call, send } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { readPref, writePref } from '../platform/comfy/userStore'
import { ASSET_TYPES, type AssetType } from './assets'

export interface AssetFolder { id: string; name: string; parent?: string }

interface Row { id: string; name: string; parent: string | null }

const TAGS = 'media-asset-tags'

const MAX_DEPTH = 3

export const TAG_MAX = 10

export const useAssetLibrary = create<{ folders: AssetFolder[]; tags: string[] }>(() => ({ folders: [], tags: [] }))

const folderOf = (row: Row): AssetFolder => ({ id: row.id, name: row.name, parent: row.parent ?? undefined })

export async function loadAssetLibrary() {
  const [rows, tags] = await Promise.all([call<{ folders: Row[] }>('/comfyreel/folders?scope=assets'), readPref<string[]>(TAGS, [])])
  useAssetLibrary.setState({ folders: (rows?.folders ?? []).map(folderOf), tags })
}

const folderDepth =(id: string | undefined): number => {
  const f = useAssetLibrary.getState().folders.find((x) => x.id === id)
  return f ? 1 + folderDepth(f.parent) : 0
}

export const canNest = (parent: string | undefined) => folderDepth(parent) < MAX_DEPTH

export const folderPath = (id: string | undefined): AssetFolder[] => {
  const f = useAssetLibrary.getState().folders.find((x) => x.id === id)
  return f ? [...folderPath(f.parent), f] : []
}

export async function addAssetFolder(name: string, parent?: string): Promise<string> {
  if (!canNest(parent)) throw new Error(`folders nest at most ${MAX_DEPTH} levels`)
  const row = await call<Row>('/comfyreel/folders', send('POST', { scope: 'assets', name, root: null, parent: parent ?? null }))
  if (!row) throw new Error(`no folder ${parent}`)
  useAssetLibrary.setState({ folders: [...useAssetLibrary.getState().folders, folderOf(row)] })
  return row.id
}

export const tagList = (): string[] => [...ASSET_TYPES, ...useAssetLibrary.getState().tags]

export const tagLabel = (tag: string) => (ASSET_TYPES.includes(tag as AssetType) ? t(`massets.type.${tag}`) : tag)

export const tagClash = (name: string) => tagList().find((x) => x === name || tagLabel(x) === name)

export async function addAssetTag(name: string) {
  const { tags } = useAssetLibrary.getState()
  useAssetLibrary.setState({ tags: [...tags, name] })
  await writePref(TAGS, [...tags, name])
}
