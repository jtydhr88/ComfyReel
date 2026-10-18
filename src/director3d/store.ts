import { create } from 'zustand'

import type { DirectorEngine, TransformMode } from './engine'
import { findEntity, type Composition, type EntityRef } from './model'

const HISTORY = 50

export type NavPanel = 'scene' | 'character' | 'camera' | 'panorama' | 'aspect' | 'code'
type ViewKind = 'director' | 'camera'

interface DirectorState {
  nodeId: string | null
  composition: Composition | null
  past: Composition[]
  future: Composition[]
  dragging: boolean
  selected: string[]
  nav: NavPanel
  navOpen: boolean
  view: ViewKind
  activeCamera: string | null
  mode: TransformMode
  labels: boolean
  snap: boolean
  tab: string
  toast: string
  engine: DirectorEngine | null
  open: (nodeId: string, composition: Composition) => void
  close: () => void
  commit: (next: Composition, transient?: boolean) => void
  undo: () => void
  redo: () => void
  select: (ids: string[]) => void
  notify: (text: string) => void
}

let toastTimer = 0

export const useDirector = create<DirectorState>((set, get) => ({
  nodeId: null,
  composition: null,
  past: [],
  future: [],
  dragging: false,
  selected: [],
  nav: 'scene',
  navOpen: true,
  view: 'director',
  activeCamera: null,
  mode: 'translate',
  labels: true,
  snap: false,
  tab: 'attrs',
  toast: '',
  engine: null,
  open: (nodeId, composition) => set({ nodeId, composition, past: [], future: [], dragging: false, selected: [], view: 'director', activeCamera: composition.cameras[0]?.id ?? null, tab: 'attrs' }),
  close: () => set({ nodeId: null, composition: null, past: [], future: [], selected: [], engine: null }),
  commit: (next, transient = false) => {
    const { composition, dragging, past } = get()
    if (!composition || next === composition) return
    set({ composition: next, past: dragging ? past : [...past, composition].slice(-HISTORY), future: [], dragging: transient })
  },
  undo: () => {
    const { past, composition, future } = get()
    if (!past.length || !composition) return
    set({ composition: past[past.length - 1], past: past.slice(0, -1), future: [composition, ...future], dragging: false })
  },
  redo: () => {
    const { past, composition, future } = get()
    if (!future.length || !composition) return
    set({ composition: future[0], past: [...past, composition], future: future.slice(1), dragging: false })
  },
  select: (selected) => set({ selected, tab: 'attrs' }),
  notify: (toast) => {
    clearTimeout(toastTimer)
    set({ toast })
    toastTimer = window.setTimeout(() => set({ toast: '' }), 2000)
  },
}))

export function selectedRefs(): EntityRef[] {
  const { composition, selected } = useDirector.getState()
  return composition ? selected.map((id) => findEntity(composition, id)).filter((r): r is EntityRef => !!r) : []
}

export const scene = () => useDirector.getState().composition!
