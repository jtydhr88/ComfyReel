import * as THREE from 'three'

import { motionPeriod } from './gait'
import { loadGltf } from './loaders'
import type { Composition, MotionClip } from './model'
import type { SampledCharacter } from './timeline'

type Take = NonNullable<SampledCharacter['motion']>

const takes = new Map<string, Promise<THREE.AnimationClip | null>>()

function loadTake(url: string): Promise<THREE.AnimationClip | null> {
  let take = takes.get(url)
  if (!take) takes.set(url, (take = loadGltf(url).then((f) => f.animations[0] ?? null, () => null)))
  return take
}

export async function motionLength(clip: MotionClip): Promise<number> {
  return clip.motion === 'mocap' ? (await loadTake(clip.source!))?.duration ?? 1 : motionPeriod(clip.motion)
}

interface Runtime { mixer: THREE.AnimationMixer; action: THREE.AnimationAction | null }

export class MotionDriver {
  private runtimes = new WeakMap<THREE.Object3D, Runtime>()
  private clips = new Map<string, THREE.AnimationClip>()

  async load(c: Composition) {
    const sources = c.animation.characterTracks.flatMap((tr) => tr.motionClips.map((m) => m.source ?? '')).filter(Boolean)
    for (const url of new Set(sources)) {
      const clip = await loadTake(url)
      if (clip) this.clips.set(url, clip)
    }
  }

  private clipOf(url: string): THREE.AnimationClip | undefined {
    if (!this.clips.has(url)) void loadTake(url).then((clip) => { if (clip) this.clips.set(url, clip) })
    return this.clips.get(url)
  }

  apply(objectOf: (id: string) => THREE.Object3D | null, characters: SampledCharacter[]): Set<string> {
    const animated = new Set<string>()
    for (const ch of characters) {
      const root = objectOf(ch.id)
      if (!root) continue
      let rt = this.runtimes.get(root)
      const clip = ch.motion && this.clipOf(ch.motion.source)
      const done = !!clip && ch.motion!.loop === false && ch.motion!.completion === 'reset' && ch.motion!.time >= spanOf(ch.motion!, clip)
      if (!ch.motion || !clip || done) {
        rt?.action?.stop()
        if (rt) rt.action = null
        continue
      }
      animated.add(ch.id)
      if (!rt) this.runtimes.set(root, (rt = { mixer: new THREE.AnimationMixer(root), action: null }))
      if (rt.action?.getClip() !== clip) {
        rt.action?.stop()
        rt.action = rt.mixer.clipAction(clip)
        rt.action.play()
      }
      const { time, sourceIn = 0, reverse } = ch.motion
      const from = Math.min(Math.max(0, sourceIn), clip.duration)
      const span = spanOf(ch.motion, clip)
      const local = ch.motion.loop === false ? Math.min(Math.max(0, time), span) : ((time % span) + span) % span
      rt.action.time = from + (reverse ? span - local : local)
      rt.mixer.update(0)
    }
    return animated
  }
}

function spanOf(motion: Take, clip: THREE.AnimationClip): number {
  const from = Math.min(Math.max(0, motion.sourceIn ?? 0), clip.duration)
  return Math.max(1e-3, Math.min(motion.sourceOut ?? clip.duration, clip.duration) - from)
}
