import { describe, expect, it } from 'vitest'

import { canvas, media, node } from '../__tests__/graph'
import { openingOf } from './store'

describe('openingOf', () => {
  it('gives the same empty opening on every read for a video that has none, so store selectors settle', () => {
    const video = canvas(node('video', { outputs: [media('clip.mp4')] }))
    const first = openingOf(video.id)
    expect(openingOf(video.id)).toBe(first)
    expect(openingOf(video.id).versions).toBe(first.versions)
    expect(first).toEqual({ title: '', keyframeSec: 0, versions: [] })
  })

  it('gives the stored opening once there is one', () => {
    const opening = { title: 'T', keyframeSec: 1, versions: [] }
    const video = canvas(node('video', { outputs: [media('clip.mp4')], opening }))
    expect(openingOf(video.id)).toBe(opening)
  })
})
