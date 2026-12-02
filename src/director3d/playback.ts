import type { DirectorEngine, ViewMode } from './engine'
import { mainCamera, type Composition } from './model'
import { MotionDriver } from './motion'
import { useDirector } from './store'
import { sampleComposition, type SampledCharacter } from './timeline'
import { useTimeline } from './timelineState'

const playbacks = new WeakMap<DirectorEngine, Playback>()

const timelineCamera = (c: Composition | null) => c && mainCamera(c)?.id

/** While playing the viewport looks through the main camera, the one the timeline animates; the view switch stays where it was. */
export function shownView(s = useDirector.getState()): ViewMode {
  if (s.view === 'camera' && s.activeCamera) return { kind: 'camera', id: s.activeCamera }
  const id = useTimeline.getState().playing && timelineCamera(s.composition)
  return id ? { kind: 'camera', id } : { kind: 'director' }
}

export function lookThroughTimeline(): () => void {
  const { composition: c, view, activeCamera, engine } = useDirector.getState()
  const id = timelineCamera(c)
  if (!id) return () => {}
  if (view === 'camera') {
    useDirector.setState({ activeCamera: id })
    return () => useDirector.setState({ activeCamera })
  }
  if (!engine) return () => {}
  const [position, target, fov] = [engine.editorCamera.position.clone(), engine.controls.target.clone(), engine.editorCamera.fov]
  engine.setView({ kind: 'camera', id })
  return () => {
    if (useDirector.getState().view === 'camera') return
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
    void this.motions.load()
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
