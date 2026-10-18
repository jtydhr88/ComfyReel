import { create } from 'zustand'

import { api, readUserJson, writeUserJson, type PromptGraph } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { shortId } from '../platform/id'
import { STYLES } from './models'

export type MaterialKind = 'style' | 'effect'

export interface Material { id: string; kind: MaterialKind; name: string; prompt: string; lora?: string; strength?: number; base?: string; builtin?: boolean }

interface Saved { custom: Material[]; favorites: string[]; recent: string[] }

const FILE = 'comfyreel/materials.json'
const RECENT_MAX = 24

const EFFECTS: Record<string, string> = {
  orbit: 'the camera makes a smooth 360 degree orbit around the subject',
  dollyZoom: 'dolly zoom vertigo effect: the camera pulls back while zooming in, the background stretches behind the subject',
  bulletTime: 'bullet time: the action freezes in mid-air while the camera sweeps around it in slow motion',
  crashZoom: 'sudden fast crash zoom into the subject with a whoosh',
  fpvDive: 'FPV drone dive: fast low flight that weaves through the scene and races toward the subject',
  whipPan: 'fast whip pan with motion blur that snaps onto the subject',
  craneReveal: 'crane shot rising up and over the foreground to reveal the whole scene',
  rackFocus: 'rack focus from the foreground to the subject, shallow depth of field',
  handheldChase: 'handheld chase camera running behind the subject, energetic shake',
  slowMotion: 'dramatic slow motion with floating particles and fine detail',
  timelapse: 'time-lapse: clouds, light and people move fast while the camera stays steady',
  speedRamp: 'speed ramp: real-time motion snaps into slow motion at the key moment, then speeds up again',
  throughLens: 'the camera flies through a small opening into the scene in one continuous move',
  glitch: 'VHS glitch look: CRT frame, scan lines, chromatic aberration and Y2K colours',
  filmBurn: 'film burn light leaks and grain flicker over the shot, vintage 16mm look',
  dreamGlow: 'dreamy soft glow, blooming highlights and drifting light particles',
}

const builtins: Material[] = [
  ...Object.entries(STYLES).map(([id, prompt]) => ({ id, kind: 'style' as const, name: '', prompt, builtin: true })),
  ...Object.entries(EFFECTS).map(([id, prompt]) => ({ id: `fx:${id}`, kind: 'effect' as const, name: '', prompt, builtin: true })),
]

export const useMaterials = create<Saved & { loras: string[] }>(() => ({ custom: [], favorites: [], recent: [], loras: [] }))

export async function loadMaterials() {
  const saved = await readUserJson<Saved>(FILE, { custom: [], favorites: [], recent: [] })
  const res = await api('/models/loras')
  useMaterials.setState({ ...saved, loras: res.ok ? await res.json() : [] })
}

function save(patch: Partial<Saved>) {
  useMaterials.setState(patch)
  const { custom, favorites, recent } = useMaterials.getState()
  void writeUserJson(FILE, { custom, favorites, recent })
}

export const allMaterials = () => [...builtins, ...useMaterials.getState().custom]

export const materialName = (m: Material) => m.name || (m.kind === 'style' ? t(`style.${m.id}`) : t(`effect.${m.id.slice(3)}`))

export const materialOf = (id: string | undefined) => (id ? allMaterials().find((m) => m.id === id) : undefined)

export function addMaterial(part: Omit<Material, 'id'>): Material {
  const m = { ...part, id: `my:${shortId()}` }
  save({ custom: [m, ...useMaterials.getState().custom] })
  return m
}

export function removeMaterial(id: string) {
  const { custom, favorites, recent } = useMaterials.getState()
  save({ custom: custom.filter((m) => m.id !== id), favorites: favorites.filter((f) => f !== id), recent: recent.filter((r) => r !== id) })
}

export function toggleMaterialFavorite(id: string) {
  const { favorites } = useMaterials.getState()
  save({ favorites: favorites.includes(id) ? favorites.filter((f) => f !== id) : [id, ...favorites] })
}

export function markUsed(id: string) {
  save({ recent: [id, ...useMaterials.getState().recent.filter((r) => r !== id)].slice(0, RECENT_MAX) })
}

export function withLora(graph: PromptGraph, style: Material | undefined, model: string): PromptGraph {
  if (!style?.lora || (style.base && style.base !== model)) return graph
  let consumer = Object.values(graph).find((n) => n.class_type === 'KSampler')
  if (!consumer) return graph
  while (graph[(consumer.inputs.model as [string, number])[0]].inputs.model) consumer = graph[(consumer.inputs.model as [string, number])[0]]
  graph.style_lora = { class_type: 'LoraLoaderModelOnly', inputs: { model: consumer.inputs.model, lora_name: style.lora, strength_model: style.strength ?? 1 } }
  consumer.inputs.model = ['style_lora', 0]
  return graph
}
