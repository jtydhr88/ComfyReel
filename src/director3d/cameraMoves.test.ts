import { describe, expect, it } from 'vitest'

import { applyCameraMove, CAMERA_MOVES, cameraMove } from './cameraMoves'
import { MAIN_CAMERA_ID, MAX_DURATION, newCamera, newComposition, type CameraTrack, type Composition, type Vec3 } from './model'
import { sampleComposition } from './timeline'
import { setKey, setSpeedCurve, trackFor } from './trackEdit'

const track = (c: Composition) => trackFor(c.animation, MAIN_CAMERA_ID)!.track as CameraTrack
const times = (c: Composition) => track(c).keyframes.map((k) => k.time)

describe('applyCameraMove', () => {
  it('replaces the keys with a two second move from the playhead', () => {
    const c = setKey(newComposition('Main'), MAIN_CAMERA_ID, ['position'], 0.5, 'Camera')
    const [moved, start] = applyCameraMove(c, 'pushIn', false, 3, 'Camera')!
    expect(start).toBe(3)
    expect(times(moved)).toEqual([3, 5])
    expect(moved.animation.duration).toBe(c.animation.duration)
    expect(moved.animation.activeCameraTrackId).toBe(track(moved).id)
  })

  it('starts from the pose shown at that time', () => {
    let c = setKey(newComposition('Main'), MAIN_CAMERA_ID, ['position'], 0, 'Camera', { position: { x: 0, y: 1, z: 4 } })
    c = setKey(c, MAIN_CAMERA_ID, ['position'], 4, 'Camera', { position: { x: 4, y: 1, z: 4 } })
    const [moved] = applyCameraMove(c, 'pedestalUp', false, 2, 'Camera')!
    expect(track(moved).keyframes[0].position).toEqual(sampleComposition(c, 2).cameras[0].position)
  })

  it('extends the timeline up to the limit and refuses when no time is left', () => {
    const c = newComposition('Main')
    const [moved] = applyCameraMove(c, 'orbit', false, c.animation.duration - 0.5, 'Camera')!
    expect(moved.animation.duration).toBe(c.animation.duration + 1.5)
    const full = { ...c, animation: { ...c.animation, duration: MAX_DURATION } }
    expect(times(applyCameraMove(full, 'pushIn', false, MAX_DURATION - 1, 'Camera')![0])).toEqual([MAX_DURATION - 1, MAX_DURATION])
    expect(applyCameraMove(full, 'pushIn', false, MAX_DURATION - 0.05, 'Camera')).toBeNull()
  })

  it('moves the main camera whichever camera is selected, as the original', () => {
    const c = { ...newComposition('Main'), cameras: [...newComposition('Main').cameras, newCamera('Side')] }
    const [moved] = applyCameraMove(c, 'orbit', false, 0, 'Camera')!
    expect(moved.animation.cameraTracks.map((tr) => tr.targetId)).toEqual([MAIN_CAMERA_ID])
  })

  it('matches the original numbers for every preset', () => {
    const pose = { position: { x: 0, y: 2, z: 10 }, lookAt: { x: 0, y: 1, z: 0 }, fov: 50 }
    const ends = Object.fromEntries(CAMERA_MOVES.map((m) => {
      const r = cameraMove(m, pose, 1, 2)
      return [m, [r.keyframes.length, r.interpolation, r.keyframes.at(-1)!.position, r.end]]
    }))
    const lift = Math.max(0.75, 0.35 * Math.hypot(0, 1, 10))
    expect(CAMERA_MOVES).toEqual(['orbit', 'halfArc', 'pushIn', 'pullOut', 'pedestalUp', 'truckRight', 'spiralUp'])
    expect(ends.orbit).toEqual([5, 'catmullRom', { x: 0, y: 2, z: 10 }, 3])
    expect(ends.halfArc[0]).toBe(4)
    expect((ends.halfArc[2] as Vec3).z).toBeCloseTo(-10, 2)
    expect(ends.pushIn).toEqual([2, 'linear', { x: 0, y: 1.65, z: 6.5 }, 3])
    expect(ends.pullOut).toEqual([2, 'linear', { x: 0, y: 2.35, z: 13.5 }, 3])
    expect(ends.pedestalUp[2]).toEqual({ x: 0, y: Math.round((2 + lift) * 1000) / 1000, z: 10 })
    expect(ends.truckRight[2]).toEqual({ x: Math.round(-lift * 1000) / 1000, y: 2, z: 10 })
    expect(ends.spiralUp.slice(0, 2)).toEqual([5, 'catmullRom'])
    expect((ends.spiralUp[2] as Vec3).y).toBeCloseTo(2 + lift, 3)
  })

  it('appends after the last key without rewriting it and clears segment curves', () => {
    let c = setKey(newComposition('Main'), MAIN_CAMERA_ID, ['position'], 0, 'Camera', { position: { x: 0, y: 1, z: 4 } })
    c = setKey(c, MAIN_CAMERA_ID, ['position', 'fov'], 2, 'Camera', { position: { x: 1, y: 1, z: 4 }, fov: 30 })
    c = setSpeedCurve(c, trackFor(c.animation, MAIN_CAMERA_ID)!, 'position', [0, 2], { preset: 'easeIn', x1: 0.42, y1: 0, x2: 1, y2: 1 })
    const [moved, start] = applyCameraMove(c, 'pushIn', true, 7, 'Camera')!
    expect(start).toBe(2)
    expect(times(moved)).toEqual([0, 2, 4])
    expect(track(moved).keyframes[1]).toEqual(track(c).keyframes[1])
    expect(track(moved).speedCurveSegments).toBeUndefined()
  })
})
