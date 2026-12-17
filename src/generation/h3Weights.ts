import { create } from 'zustand'

import { api, choices, setModelSwaps } from '../platform/comfy/api'
import { readPref, writePref } from '../platform/comfy/userStore'
import { loadModels } from './models'

const PREF = 'h3-weights'

/** The weight files the built-in MiniMax H3 workflows name, and which other files can stand in for each. */
export const H3_SLOTS = [
  { id: 'fl2va', file: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', node: 'UNETLoader', input: 'unet_name', family: /^minimax_h3_fl2va_/ },
  { id: 'ref2va', file: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', node: 'UNETLoader', input: 'unet_name', family: /^minimax_h3_ref2va_/ },
  { id: 'textEncoder', file: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', node: 'CLIPLoader', input: 'clip_name', family: /^qwen3vl_32b_minimax_h3_/ },
] as const

type Slot = (typeof H3_SLOTS)[number]
type Picks = Partial<Record<Slot['id'], string>>

/** `picks`: the chosen file per slot, absent for the built-in one. `files`: what this ComfyUI has for each slot. */
export const useH3Weights = create<{ picks: Picks; files: Picks & Partial<Record<Slot['id'], string[]>> }>(() => ({ picks: {}, files: {} }))

function parsePicks(raw: unknown): Picks {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(H3_SLOTS.flatMap((slot) => {
    const file = (raw as Record<string, unknown>)[slot.id]
    return typeof file === 'string' && file !== slot.file && slot.family.test(file) ? [[slot.id, file]] : []
  }))
}

function apply(picks: Picks) {
  useH3Weights.setState({ picks })
  setModelSwaps(Object.fromEntries(H3_SLOTS.flatMap((slot) => (picks[slot.id] ? [[slot.file, picks[slot.id]!]] : []))))
}

export async function loadH3Weights() {
  apply(parsePicks(await readPref<unknown>(PREF, null)))
}

export function setH3Weight(id: Slot['id'], file: string) {
  const picks = parsePicks({ ...useH3Weights.getState().picks, [id]: file })
  apply(picks)
  // which models count as installed depends on the files the workflows name
  void loadModels()
  void writePref(PREF, picks)
}

const baseName = (file: unknown) => String(file).replaceAll('\\', '/').split('/').pop()!

async function installedFor(slot: Slot): Promise<string[]> {
  const res = await api(`/object_info/${slot.node}`).catch(() => null)
  const def = res?.ok ? (await res.json())[slot.node] : undefined
  const names = choices(def?.input?.required?.[slot.input]).map(baseName)
  return [...new Set(names.filter((name) => slot.family.test(name)))].sort()
}

export async function loadH3Files() {
  const found = await Promise.all(H3_SLOTS.map(async (slot) => [slot.id, await installedFor(slot)] as const))
  useH3Weights.setState({ files: Object.fromEntries(found) })
}
