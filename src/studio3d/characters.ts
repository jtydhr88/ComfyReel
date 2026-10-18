import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import type { BodyType } from '../director3d/model'
import { bodyPreset } from '../director3d/presets'
import { HUMAN_HEIGHT, loadHuman, Rig, SCENE3D } from '../director3d/rig'

const LIBRARIES = ['animations/human-base-animations.glb', 'animations/human-addon-animations.glb']
const FADE = 0.3

const BODIES: Record<string, BodyType> = { male: 'mannequin', female: 'female', boy: 'teen', girl: 'child', hero_m: 'muscular', hero_f: 'slim' }

export const CLIPS: Record<string, string> = {
  stand: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sit: 'Sitting_Idle_Loop', wave: 'Greeting', point: 'Interact',
  talk: 'Idle_Talking_Loop', phone: 'Idle_TalkingPhone_Loop', arms_crossed: 'Idle_FoldArms_Loop', dance: 'Dance_Loop',
  fight: 'Fighting Idle', bow: 'Bow', nod: 'Head Nod', crouch: 'Crouch_Idle_Loop', sleep: 'Sleeping', cheer: 'Victory',
  tired: 'Tired Hunched', angry: 'Angry', listen: 'Idle Listening',
}

export interface Segment { clip: string; start: number }

let library: Promise<Map<string, THREE.AnimationClip>> | null = null

function clips() {
  library ??= Promise.all(LIBRARIES.map((f) => new GLTFLoader().loadAsync(`${SCENE3D}/${f}`).then((g) => g.animations).catch(() => [])))
    .then((sets) => new Map(sets.flat().map((c) => [c.name, c] as const)))
  return library
}

export class Actor {
  readonly root: THREE.Group
  private mixer: THREE.AnimationMixer
  private actions = new Map<string, THREE.AnimationAction>()
  private segments: Segment[] = []

  private constructor(rig: Rig, library: Map<string, THREE.AnimationClip>) {
    this.root = rig.object
    this.mixer = new THREE.AnimationMixer(rig.model)
    for (const name of new Set(Object.values(CLIPS))) {
      const clip = library.get(name)
      if (!clip) continue
      const tracks = clip.tracks.filter((tr) => !tr.name.endsWith('.scale') && rig.model.getObjectByName(tr.name.slice(0, tr.name.lastIndexOf('.'))))
      const action = this.mixer.clipAction(new THREE.AnimationClip(clip.name, clip.duration, tracks))
      action.setEffectiveWeight(0)
      action.play()
      this.actions.set(name, action)
    }
  }

  static async create(body: string | undefined, child: boolean, color: string, height: number): Promise<Actor> {
    const preset = bodyPreset(BODIES[body ?? ''] ?? (child ? 'child' : 'mannequin'))
    const [template, library] = await Promise.all([loadHuman(preset.model), clips()])
    const rig = new Rig(template, preset)
    rig.setColor(color)
    rig.object.scale.setScalar(height / HUMAN_HEIGHT)
    return new Actor(rig, library)
  }

  setSegments(segments: Segment[]) {
    this.segments = segments
  }

  at(t: number) {
    if (!this.segments.length || !this.actions.size) return
    let i = 0
    while (i + 1 < this.segments.length && this.segments[i + 1].start <= t) i++
    const current = this.segments[i]
    const previous = this.segments[i - 1]
    const blend = previous ? Math.min(1, (t - current.start) / FADE) : 1
    for (const [name, action] of this.actions) {
      const seg = name === current.clip ? current : previous && name === previous.clip && blend < 1 ? previous : null
      action.setEffectiveWeight(!seg ? 0 : seg === current ? blend : 1 - blend)
      if (seg) action.time = (t - seg.start) % action.getClip().duration
    }
    this.mixer.update(0)
  }

  bones(): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    this.root.traverse((o) => { if (o instanceof THREE.Bone) out.push(o) })
    return out
  }
}
