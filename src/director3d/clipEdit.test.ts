import { describe, expect, it } from 'vitest'

import { compile } from './agent/compile'
import { validate } from './agent/validate'
import { dragClip, duplicateClip } from './clipEdit'
import { newComposition, type CharacterTrack, type Composition } from './model'
import { addMotionClip, trackFor } from './trackEdit'

const scene = (): Composition => compile(validate({ commands: [{ op: 'add_character', ref: 'hero', at: { x: 0, z: 0.5 } }] }), newComposition('Main'), {}).composition

const clipsOf = (c: Composition) => {
  const tr = trackFor(c.animation, c.characters[0].id)!.track as CharacterTrack
  return { id: tr.id, clips: tr.motionClips.map((m) => [m.motion, m.start, m.end, m.id] as const) }
}

describe('dragClip', () => {
  it('moves and trims a clip without crossing its neighbours or the timeline', () => {
    const base = scene()
    const hero = base.characters[0].id
    const c = addMotionClip(addMotionClip(base, hero, 'walk', 6, 'Camera'), hero, 'wave', 2, 'Camera')
    const { id, clips } = clipsOf(c)
    const wave = clips.find((m) => m[0] === 'wave')![3]
    const span = (x: Composition) => clipsOf(x).clips.filter((m) => m[0] === 'wave').map((m) => [m[1], m[2]])[0]
    expect(span(dragClip(c, id, wave, 'move', -1))).toEqual([1, 5])
    expect(span(dragClip(c, id, wave, 'move', -5))).toEqual([0, 4])
    expect(span(dragClip(c, id, wave, 'move', 3))).toEqual([2, 6])
    expect(span(dragClip(c, id, wave, 'end', -3.95))).toEqual([2, 2.1])
    const trimmed = dragClip(c, id, wave, 'start', 1.5)
    expect(span(trimmed)).toEqual([3.5, 6])
    expect((trackFor(trimmed.animation, hero)!.track as CharacterTrack).motionClips.find((m) => m.id === wave)!.offset).toBe(1.5)
  })
})

describe('duplicateClip', () => {
  it('keeps a clip that already runs to the end of the timeline', () => {
    const base = scene()
    const c = addMotionClip(base, base.characters[0].id, 'walk', 0, 'Camera')
    const before = clipsOf(c)
    const after = clipsOf(duplicateClip(c, before.id, before.clips[0][3]))
    expect(after.clips).toEqual(before.clips)
  })

  it('places the copy right after the source', () => {
    const base = scene()
    const hero = base.characters[0].id
    const c = addMotionClip(addMotionClip(base, hero, 'walk', 4, 'Camera'), hero, 'wave', 1, 'Camera')
    const { id, clips } = clipsOf(c)
    const wave = clips.find((m) => m[0] === 'wave')!
    const out = clipsOf(duplicateClip(c, id, wave[3])).clips.filter((m) => m[0] === 'wave')
    expect(out.map((m) => [m[1], m[2]])).toEqual([[1, 4], [4, 7]])
  })
})
