import * as THREE from 'three'

import type { DirectorEngine } from './engine'
import type { Vec3 } from './model'

export type EditorView = 'start' | 'default' | 'top' | 'front'
interface Pose { position: THREE.Vector3; target: THREE.Vector3 }

/** The original opens on the main camera's first pose; its reset view (H) looks at the origin from low in front. */
const FIXED: Record<'start' | 'default', [Vec3, Vec3]> = {
  start: [{ x: 0, y: 2.2, z: 10 }, { x: 0, y: 1.2, z: 0 }],
  default: [{ x: 0, y: 1.2, z: 10 }, { x: 0, y: 0, z: 0 }],
}
const SIDES = { top: new THREE.Vector3(0, 1, 0.001).normalize(), front: new THREE.Vector3(0, 0, 1) }
const GLIDE_MS = 550

/** Top and front keep the point looked at and the distance to it, as the original's T and Y do. */
export function viewPose(view: EditorView, from: Pose, toWorld: (v: Vec3) => THREE.Vector3): Pose {
  if (view === 'start' || view === 'default') return { position: toWorld(FIXED[view][0]), target: toWorld(FIXED[view][1]) }
  return { position: from.target.clone().addScaledVector(SIDES[view], from.position.distanceTo(from.target)), target: from.target.clone() }
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Moves the director's view at once, or over the original's 550 ms ease when `glide` is set (the reset button). */
export function showView(engine: DirectorEngine, view: EditorView, glide = false) {
  const camera = engine.editorCamera
  const controls = engine.controls
  const from = { position: camera.position.clone(), target: controls.target.clone() }
  const to = viewPose(view, from, (v) => engine.root.localToWorld(new THREE.Vector3(v.x, v.y, v.z)))
  let done = glide ? 0 : 1
  const step = (dt: number) => {
    done = Math.min(1, done + (dt * 1000) / GLIDE_MS)
    camera.position.lerpVectors(from.position, to.position, ease(done))
    controls.target.lerpVectors(from.target, to.target, ease(done))
    if (done === 1) engine.frameHooks.delete(step)
  }
  if (!glide) return step(0)
  engine.frameHooks.add(step)
}
