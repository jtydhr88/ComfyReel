import { create } from 'zustand'

import { api } from '../platform/comfy/api'
import { readPref, writePref } from '../platform/comfy/userStore'
import { lang } from '../platform/i18n'

declare global {
  interface Window { queryLocalFonts?: () => Promise<{ family: string }[]> }
}

type Source = 'uploaded' | 'bundled'
export interface Font { family: string; source: Source; url: string; label?: string; weight?: string }
type Access = 'prompt' | 'granted' | 'denied' | 'unsupported'

interface FontState {
  fonts: Font[]
  system: string[]
  access: Access
  pinned: string[]
  recent: string[]
  loaded: Set<string>
}

const DIR = 'comfyreel/fonts'
const PREFS = 'fonts'
const RECENT_MAX = 8
const COMMON = ['Microsoft YaHei', 'SimHei', 'SimSun', 'KaiTi', 'FangSong', 'PingFang SC', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Impact']
const FONT_FILE = /\.(ttf|otf|woff2)$/i

export const useFonts = create<FontState>(() => ({
  fonts: [], system: COMMON, access: window.queryLocalFonts ? 'prompt' : 'unsupported', pinned: [], recent: [], loaded: new Set(),
}))

const userPath = (file: string) => `/userdata/${encodeURIComponent(`${DIR}/${file}`)}`
const uploaded = (file: string): Font => ({ family: file.replace(FONT_FILE, ''), source: 'uploaded', url: userPath(file) })

async function listUploaded(): Promise<Font[]> {
  const res = await api(`/userdata?dir=${encodeURIComponent(DIR)}`, { cache: 'no-store' })
  const files: string[] = res.ok ? await res.json() : []
  return files.filter((f) => FONT_FILE.test(f)).map(uploaded)
}

async function listBundled(): Promise<Font[]> {
  const res = await fetch('/comfyreel/fonts/manifest.json')
  const rows: { family: string; file: string; zh?: string; weight?: string }[] = res.ok ? await res.json() : []
  return rows.map((r) => ({ family: r.family, source: 'bundled', url: `/comfyreel/fonts/${encodeURIComponent(r.file)}`, label: lang === 'zh' ? r.zh : undefined, weight: r.weight }))
}

let catalog: Promise<void> | null = null

export function loadCatalog() {
  catalog ??= Promise.all([listUploaded(), listBundled(), readPref(PREFS, { pinned: [] as string[], recent: [] as string[] })])
    .then(([own, bundled, prefs]) => useFonts.setState({ fonts: [...own, ...bundled], pinned: prefs.pinned, recent: prefs.recent }))
    .catch((e) => { catalog = null; throw e })
  return catalog
}

const faces = new Map<string, Promise<void>>()

function loadFace(font: Font) {
  let face = faces.get(font.family)
  if (!face) {
    face = (async () => {
      const res = await (font.source === 'uploaded' ? api(font.url) : fetch(font.url))
      if (!res.ok) throw new Error(`font ${font.family}: ${res.status}`)
      document.fonts.add(await new FontFace(font.family, await res.arrayBuffer(), { weight: font.weight }).load())
      useFonts.setState((s) => ({ loaded: new Set(s.loaded).add(font.family) }))
    })().catch((e) => {
      faces.delete(font.family)
      console.warn(e)
    })
    faces.set(font.family, face)
  }
  return face
}

export async function loadFonts(families: (string | undefined)[]) {
  const wanted = families.filter((f): f is string => !!f)
  if (!wanted.length) return
  await loadCatalog()
  const { fonts } = useFonts.getState()
  await Promise.all([...new Set(wanted)].map((f) => {
    const font = fonts.find((x) => x.family === f)
    return font && loadFace(font)
  }))
}

export async function querySystem() {
  try {
    const data = await window.queryLocalFonts!()
    useFonts.setState({ system: [...new Set(data.map((d) => d.family))].sort((a, b) => a.localeCompare(b)), access: 'granted' })
  } catch {
    useFonts.setState({ access: 'denied' })
  }
}

export async function checkSystem() {
  if (useFonts.getState().access !== 'prompt') return
  const { state } = await navigator.permissions.query({ name: 'local-fonts' as PermissionName })
  if (state === 'granted') await querySystem()
  else if (state === 'denied') useFonts.setState({ access: 'denied' })
}

const savePrefs = () => {
  const { pinned, recent } = useFonts.getState()
  void writePref(PREFS, { pinned, recent })
}

export function togglePin(family: string) {
  useFonts.setState((s) => ({ pinned: s.pinned.includes(family) ? s.pinned.filter((f) => f !== family) : [...s.pinned, family] }))
  savePrefs()
}

export function markRecent(family: string) {
  useFonts.setState((s) => ({ recent: [family, ...s.recent.filter((f) => f !== family)].slice(0, RECENT_MAX) }))
  savePrefs()
}

export async function uploadFont(file: File) {
  const res = await api(`${userPath(file.name)}?overwrite=true&full_info=false`, { method: 'POST', body: file })
  if (!res.ok) throw new Error(`upload ${file.name} failed: ${res.status}`)
  const font = uploaded(file.name)
  useFonts.setState((s) => ({ fonts: [font, ...s.fonts.filter((f) => f.family !== font.family)] }))
  await loadFace(font)
  return font.family
}
