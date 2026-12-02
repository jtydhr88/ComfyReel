import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { compile } from './agent/compile'
import { validate } from './agent/validate'
import { newComposition, type CharacterTrack, type Composition } from './model'
import { addMotionClip, trackFor } from './trackEdit'
import { TrackClip } from './TrackClip'

describe('TrackClip', () => {
  it('opens the menu on a click and moves the clip on a drag in one final commit', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const base = compile(validate({ commands: [{ op: 'add_character', ref: 'hero', at: { x: 0, z: 0 } }] }), newComposition('Main'), {}).composition
    const c = addMotionClip(base, base.characters[0].id, 'wave', 2, 'Camera')
    const tr = trackFor(c.animation, c.characters[0].id)!.track as CharacterTrack
    const commits: [Composition, boolean | undefined][] = []
    const menus: number[] = []
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(
      <TrackClip composition={c} trackId={tr.id} clip={tr.motionClips[0]} pps={100} style={{}} commit={(next, transient) => commits.push([next, transient])} openMenu={(x) => menus.push(x)} />,
    ))
    const el = host.querySelector('.d3t-clip')!
    Object.assign(el, { setPointerCapture: () => {}, getBoundingClientRect: () => ({ left: 200, right: 1000 }) })
    const pointer = (type: string, clientX: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, pointerId: 1 }))
    await act(async () => {
      pointer('pointerdown', 500)
      pointer('pointerup', 500)
    })
    expect(menus).toEqual([500])
    await act(async () => {
      pointer('pointerdown', 500)
      pointer('pointermove', 400)
      pointer('pointerup', 400)
    })
    expect(commits.map(([, transient]) => transient)).toEqual([true, undefined])
    const moved = (trackFor(commits[1][0].animation, c.characters[0].id)!.track as CharacterTrack).motionClips[0]
    expect([moved.start, moved.end]).toEqual([1, c.animation.duration - 1])
    expect(menus).toHaveLength(1)
    act(() => root.unmount())
  })
})
