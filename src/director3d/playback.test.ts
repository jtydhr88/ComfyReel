import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { compile } from './agent/compile'
import { validate } from './agent/validate'
import type { DirectorEngine, ViewMode } from './engine'
import { newComposition } from './model'
import { lookThroughTimeline, shownView } from './playback'
import { useDirector } from './store'
import { useTimeline } from './timelineState'
import { ensureTrack } from './trackEdit'

const base = () => compile(validate({ commands: [{ op: 'add_camera', ref: 'side', shot_size: 'full', side: 'left' }] }), newComposition('Main'), {}).composition

function fakeEngine() {
  const views: ViewMode[] = []
  const editorCamera = new THREE.PerspectiveCamera(50)
  const controls = { target: new THREE.Vector3(), update: () => {} }
  const engine = {
    editorCamera,
    controls,
    invalidate: () => {},
    setView: (v: ViewMode) => {
      views.push(v)
      if (v.kind !== 'camera') return
      editorCamera.fov = 30
      editorCamera.position.set(9, 9, 9)
    },
  } as unknown as DirectorEngine
  return { engine, views }
}

describe('lookThroughTimeline', () => {
  it('switches camera view from another camera to the main camera and back, as the original plays through it', () => {
    const c = base()
    const side = c.cameras[1].id
    useDirector.getState().open('node', ensureTrack(c, c.cameras[0].id, 'Camera')![0])
    useDirector.setState({ view: 'camera', activeCamera: side })
    const restore = lookThroughTimeline()
    expect(useDirector.getState()).toMatchObject({ view: 'camera', activeCamera: c.cameras[0].id })
    restore()
    expect(useDirector.getState()).toMatchObject({ view: 'camera', activeCamera: side })
  })

  it('borrows the camera picture in director view, keeps the switch, and puts the director view back on pause', () => {
    const c = base()
    const { engine, views } = fakeEngine()
    engine.editorCamera.position.set(1, 2, 3)
    engine.controls.target.set(0, 1, 0)
    useDirector.getState().open('node', c)
    useDirector.setState({ engine })
    useTimeline.getState().set({ playing: true })
    const restore = lookThroughTimeline()
    expect(views).toEqual([{ kind: 'camera', id: c.cameras[0].id }])
    expect(useDirector.getState().view).toBe('director')
    expect(shownView()).toEqual({ kind: 'camera', id: c.cameras[0].id })
    useTimeline.getState().set({ playing: false })
    restore()
    expect(views.at(-1)).toEqual({ kind: 'director' })
    expect([engine.editorCamera.position.toArray(), engine.controls.target.toArray(), engine.editorCamera.fov]).toEqual([[1, 2, 3], [0, 1, 0], 50])
    expect(shownView()).toEqual({ kind: 'director' })
    useDirector.setState({ engine: null })
  })
})
