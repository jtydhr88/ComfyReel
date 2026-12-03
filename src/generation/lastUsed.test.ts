import { beforeEach, describe, expect, it } from 'vitest'

import { useReel } from '../canvas/store'
import { rememberUse } from './lastUsed'
import { AUTO_RATIO, modelsFor } from './models'
import { bestMode, ignoredMedia } from './videoModes'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('rememberUse', () => {
  it('starts a new node from the model and ratio last used for its kind', () => {
    const other = modelsFor('image')[1]
    rememberUse('image', { model: other.id, ratio: '9:16' })
    const id = useReel.getState().addNode('image', { x: 0, y: 0 })
    const made = useReel.getState().nodes.find((n) => n.id === id)!
    expect(made.data.model).toBe(other.id)
    expect((made.data.settings as { ratio: string }).ratio).toBe('9:16')
  })

  it('does not carry the adaptive ratio or a model that is gone over to new nodes', () => {
    rememberUse('video', { model: 'no-such-model', ratio: '4:3' })
    rememberUse('video', { ratio: AUTO_RATIO })
    const id = useReel.getState().addNode('video', { x: 0, y: 0 })
    const made = useReel.getState().nodes.find((n) => n.id === id)!
    expect(made.data.model).toBe(modelsFor('video')[0].id)
    expect((made.data.settings as { ratio: string }).ratio).toBe('4:3')
  })
})

describe('ignoredMedia', () => {
  it('names the linked media a mode does not use, and the best mode uses all of it', () => {
    const counts = { images: 1, videos: 1, audios: 0 }
    expect(ignoredMedia('image', counts)).toEqual(['videos'])
    expect(ignoredMedia(bestMode(counts), counts)).toEqual([])
  })
})
