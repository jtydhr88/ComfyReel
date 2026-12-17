import { afterEach, describe, expect, it, vi } from 'vitest'

import * as userStore from '../platform/comfy/userStore'
import { loadWorkflow } from '../platform/comfy/api'
import { H3_SLOTS, loadH3Weights, setH3Weight, useH3Weights } from './h3Weights'

vi.mock('./models', () => ({ loadModels: vi.fn<() => Promise<void>>() }))

const BF16 = 'minimax_h3_fl2va_pruned_bf16.safetensors'
const ENCODER = 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors'
const WORKFLOWS = ['t2v-minimax-h3.api.json', 'i2v-minimax-h3.api.json', 'r2v-minimax-h3.api.json']

const saved = async (value: unknown) => {
  vi.spyOn(userStore, 'readPref').mockResolvedValue(value)
  await loadH3Weights()
}

const loaded = async (name: string) => Object.values(await loadWorkflow(name)).flatMap((n) => [n.inputs.unet_name, n.inputs.clip_name].filter(Boolean))

afterEach(async () => {
  await saved(null)
  vi.restoreAllMocks()
})

describe('MiniMax H3 weight files', () => {
  it('leaves the built-in workflows as they ship until a file is picked', async () => {
    await saved(null)
    expect(await loaded('i2v-minimax-h3.api.json')).toEqual(expect.arrayContaining([H3_SLOTS[0].file, H3_SLOTS[2].file]))
  })

  it('loads the picked diffusion model and text encoder', async () => {
    await saved({ fl2va: BF16, textEncoder: ENCODER })
    for (const name of WORKFLOWS.slice(0, 2)) expect((await loaded(name)).sort()).toEqual([BF16, ENCODER])
    expect((await loaded('r2v-minimax-h3.api.json')).sort()).toEqual([H3_SLOTS[1].file, ENCODER])
  })

  it('every slot names a file that a built-in workflow loads', async () => {
    const named = (await Promise.all(WORKFLOWS.map(loaded))).flat()
    for (const slot of H3_SLOTS) expect(named).toContain(slot.file)
  })

  it('ignores a saved value that is not a file of the slot', async () => {
    await saved({ fl2va: 'z_image_turbo_bf16.safetensors', ref2va: 3, textEncoder: ENCODER, other: BF16 })
    expect(useH3Weights.getState().picks).toEqual({ textEncoder: ENCODER })
  })

  it('saves a pick and drops it again when the default is picked', async () => {
    const write = vi.spyOn(userStore, 'writePref').mockResolvedValue(null)
    setH3Weight('fl2va', BF16)
    expect(write).toHaveBeenLastCalledWith('h3-weights', { fl2va: BF16 })
    setH3Weight('fl2va', H3_SLOTS[0].file)
    expect(write).toHaveBeenLastCalledWith('h3-weights', {})
    expect(await loaded('i2v-minimax-h3.api.json')).toContain(H3_SLOTS[0].file)
  })
})
