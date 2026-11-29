import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ file: {} as unknown }))
vi.mock('../platform/comfy/userStore', () => ({
  readPref: async () => store.file,
  writePref: async (_: string, value: unknown) => { store.file = value },
}))

import { arranged, loadPicks, moved, orderedIds, pick, prefsFor, resetBar, setBar, slotIds, usePicks, useToolbarPrefs } from './toolbarPrefs'
import { LAYOUTS, type Slot } from './ui/layouts'

beforeEach(() => { store.file = {}; useToolbarPrefs.setState({ prefs: {}, loaded: false }) })

const ids = (list: Slot[]) => list.map((s) => (typeof s === 'string' ? s : s.slot))

describe('toolbar preferences', () => {
  it('keeps the default layout until the user changes it', () => {
    expect(arranged(LAYOUTS.image, undefined)).toBe(LAYOUTS.image)
    expect(prefsFor('audio', LAYOUTS.audio)).toEqual({ order: slotIds(LAYOUTS.audio), hidden: [] })
  })

  it('orders and hides tools, and new tools still show up', () => {
    const out = arranged(LAYOUTS.audio, { order: ['stem', 'edit'], hidden: ['voice'] })
    expect(ids(out)).toEqual(['stem', 'edit', 'split', 'actions', 'sep'])
    expect(orderedIds(LAYOUTS.audio, { order: ['gone', 'voice'], hidden: [] })).toEqual(['voice', 'edit', 'split', 'stem', 'actions'])
  })

  it('moves a tool one step and stops at the ends', () => {
    expect(moved(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
  })

  it('saves per toolbar as a preference and restores the default', async () => {
    await setBar('video', { order: ['frame'], hidden: ['final'] })
    expect(store.file).toEqual({ video: { order: ['frame'], hidden: ['final'] } })
    await setBar('image', { order: [], hidden: ['marks'] })
    await resetBar('video')
    expect(store.file).toEqual({ image: { order: [], hidden: ['marks'] } })
  })

  it('remembers the last picked split tool across reloads', async () => {
    store.file = { 'image.edit': 2 }
    await loadPicks()
    expect(usePicks.getState()['image.edit']).toBe(2)
    await pick('image.edit', 4)
    expect(store.file).toEqual({ 'image.edit': 4 })
  })
})
