import { create } from 'zustand'

import type { DirectorEngine, ViewMode } from './engine'
import { mainCamera, type Composition } from './model'
import { MotionDriver } from './motion'
import { useDirector } from './store'
import { sampleComposition, type SampledCharacter } from './timeline'
import { useTimeline } from './timelineState'

const playbacks = new WeakMap<DirectorEngine, Playback>()

const timelineCamera = (c: Composition | null) => c && mainCamera(c)?.id

export const useLookThrough = create<{ main: boolean }>(() => ({ main: false }))

export function shownView(s = useDirector.getState()): ViewMode {
  const id = timelineCamera(s.composition)
  if (id && (useTimeline.getState().playing || (s.view === 'camera' && useLookThrough.getState().main))) return { kind: 'camera', id }
  return s.view === 'camera' && s.activeCamera ? { kind: 'camera', id: s.activeCamera } : { kind: 'director' }
}

export function watchPreview(): () => void {
  const scrub = useTimeline.subscribe((s, prev) => {
    if (s.time !== prev.time && !s.playing && !prev.playing && s.exporting === null && useDirector.getState().view === 'camera') useLookThrough.setState({ main: true })
  })
  const pick = useDirector.subscribe((s, prev) => {
    if (s.view !== prev.view || s.activeCamera !== prev.activeCamera) useLookThrough.setState({ main: false })
  })
  return () => {
    scrub()
    pick()
    useLookThrough.setState({ main: false })
  }
}

export function lookThroughTimeline(): () => void {
  const { composition: c, view, engine } = useDirector.getState()
  const id = timelineCamera(c)
  if (!id) return () => {}
  if (view === 'camera') {
    useLookThrough.setState({ main: true })
    return () => useLookThrough.setState({ main: false })
  }
  if (!engine) return () => {}
  const [position, target, fov] = [engine.editorCamera.position.clone(), engine.controls.target.clone(), engine.editorCamera.fov]
  engine.setView({ kind: 'camera', id })
  return () => {
    if (useDirector.getState().view === 'camera') return useLookThrough.setState({ main: false })
    engine.setView({ kind: 'director' })
    engine.editorCamera.position.copy(position)
    engine.controls.target.copy(target)
    engine.editorCamera.fov = fov
    engine.editorCamera.updateProjectionMatrix()
    engine.controls.update()
    engine.invalidate()
  }
}

export class Playback {
  readonly motions = new MotionDriver()
  private last: Composition | null = null
  private moving = new Set<string>()

  private constructor(readonly engine: DirectorEngine) {
    engine.sampler = (c, t) => (this.last = sampleComposition(c, t))
  }

  static of(engine: DirectorEngine): Playback {
    let p = playbacks.get(engine)
    if (!p) playbacks.set(engine, (p = new Playback(engine)))
    return p
  }

  seek(time: number) {
    this.engine.sampleAt(time)
    if (!this.last) return
    const characters = this.last.characters as SampledCharacter[]
    const animated = this.motions.apply((id) => this.engine.objectOf(id), characters)
    for (const ch of characters) {
      if (animated.has(ch.id)) this.moving.add(ch.id)
      else if (this.moving.delete(ch.id)) this.engine.setPose(ch.id, ch.jointAngles)
    }
  }
}
