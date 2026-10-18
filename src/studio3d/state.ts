import { create } from 'zustand'

import type { Message, StudioMeta, StudioSettings } from './projects'
import type { Spec, V3 } from './spec'

const HISTORY = 50

type SaveState = 'saved' | 'dirty' | 'saving'
export interface Waypoint { camera: string; index: number }

interface State {
  meta: StudioMeta | null
  settings: StudioSettings
  spec: Spec | null
  messages: Message[]
  past: Spec[]
  future: Spec[]
  selected: string | null
  waypoint: Waypoint | null
  time: number
  playing: boolean
  mode: 'compose' | 'animation'
  view: string | null
  generating: boolean
  pending: string | null
  ready: boolean
  save: SaveState
  set: (patch: Partial<State>) => void
  edit: (spec: Spec) => void
  undo: () => void
  redo: () => void
}

export const useStudio = create<State>((set, get) => ({
  meta: null,
  settings: { aspect: '16:9', duration: 'auto' },
  spec: null,
  messages: [],
  past: [],
  future: [],
  selected: null,
  waypoint: null,
  time: 0,
  playing: false,
  mode: 'compose',
  view: null,
  generating: false,
  pending: null,
  ready: false,
  save: 'saved',
  set: (patch) => set(patch),
  edit: (spec) => {
    const { spec: prev, past } = get()
    set({ spec, past: prev ? [...past, prev].slice(-HISTORY) : past, future: [], save: 'dirty' })
  },
  undo: () => {
    const { past, spec, future } = get()
    if (!past.length || !spec) return
    set({ spec: past[past.length - 1], past: past.slice(0, -1), future: [spec, ...future], save: 'dirty' })
  },
  redo: () => {
    const { past, spec, future } = get()
    if (!future.length || !spec) return
    set({ spec: future[0], past: [...past, spec], future: future.slice(1), save: 'dirty' })
  },
}))

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const round = (v: V3): V3 => v.map((x) => Math.round(x * 1000) / 1000) as V3

export function moveElement(spec: Spec, id: string, delta: V3, yaw: number): Spec {
  const camera = spec.cameras.find((c) => c.id === id)
  if (camera) {
    const keyframes = camera.keyframes.map((k) => ({
      ...k,
      position: round(add(k.position, delta)),
      look_at: typeof k.look_at === 'string' ? k.look_at : round(add(k.look_at, delta)),
    }))
    return { ...spec, cameras: spec.cameras.map((c) => (c === camera ? { ...c, keyframes } : c)) }
  }
  return {
    ...spec,
    objects: spec.objects.map((o) => (o.id === id ? { ...o, position: round(add(o.position, delta)), rotation_y: Math.round(o.rotation_y + yaw) } : o)),
    animations: spec.animations.map((a) => (a.target === id
      ? {
        ...a,
        keyframes: a.keyframes.map((k) => ({
          ...k,
          ...(k.position ? { position: round(add(k.position, delta)) } : {}),
          ...(k.rotation_y !== undefined ? { rotation_y: Math.round(k.rotation_y + yaw) } : {}),
        })),
      }
      : a)),
  }
}

export function removeElement(spec: Spec, id: string): Spec {
  const cameras = spec.cameras.filter((c) => c.id !== id)
  if (!cameras.length) return spec
  return {
    ...spec,
    objects: spec.objects.filter((o) => o.id !== id),
    animations: spec.animations.filter((a) => a.target !== id),
    cameras,
    shots: spec.shots.map((s) => (s.camera === id ? { ...s, camera: cameras[0].id } : s)),
  }
}

export const elementName = (spec: Spec, id: string) => spec.objects.find((o) => o.id === id)?.name ?? spec.cameras.find((c) => c.id === id)?.name ?? id
