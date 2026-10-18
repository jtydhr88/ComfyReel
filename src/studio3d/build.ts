import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { api } from '../platform/comfy/api'
import { Actor, CLIPS, type Segment } from './characters'
import { buildGround, buildProp } from './objects'
import { PEOPLE, sample, type SpecCamera, type Spec, type SpecObject, type V3 } from './spec'

export const FPS = 24
const UP = new THREE.Vector3(0, 1, 0)

interface Motion { position: V3[]; yaw: number[] }

export interface Built {
  content: THREE.Group
  nodes: Map<string, THREE.Object3D>
  actors: Map<string, Actor>
  cameras: Map<string, THREE.PerspectiveCamera>
  motions: Map<string, Motion>
  heights: Map<string, number>
}

const models = new Map<string, Promise<THREE.Group>>()

function importedModel(src: string) {
  if (!models.has(src)) models.set(src, api(src.replace(/^\/api/, '')).then((r) => r.arrayBuffer()).then((buf) => new GLTFLoader().parseAsync(buf, '')).then((g) => g.scene))
  return models.get(src)!.then((scene) => scene.clone())
}

const heightOf = (o: SpecObject) => (o.type === 'child' ? 1.15 : o.size && o.size[1] > 0.5 && o.size[1] < 2.5 ? o.size[1] : 1.7)

function frames(spec: Spec) {
  return Array.from({ length: Math.round(spec.duration * FPS) + 1 }, (_, i) => i / FPS)
}

function motion(spec: Spec, o: SpecObject): { motion: Motion; speed: number[] } | null {
  const anim = spec.animations.find((a) => a.target === o.id)
  if (!anim) return null
  const keys = anim.keyframes
  const at = (t: number) => sample(keys, t, (k) => k.position ?? o.position)
  const auto = !keys.some((k) => k.rotation_y !== undefined)
  let yaw = THREE.MathUtils.degToRad(o.rotation_y)
  const out: Motion = { position: [], yaw: [] }
  const speed: number[] = []
  for (const t of frames(spec)) {
    const p = at(t)
    const q = at(t + 0.05)
    const dx = q[0] - p[0]
    const dz = q[2] - p[2]
    const v = Math.hypot(dx, dz) / 0.05
    if (auto && v > 0.15) yaw = Math.atan2(dx, dz)
    out.position.push(p)
    out.yaw.push(auto ? yaw : THREE.MathUtils.degToRad(sample(keys, t, (k) => k.rotation_y ?? o.rotation_y)))
    speed.push(v)
  }
  return { motion: out, speed }
}

function segments(spec: Spec, o: SpecObject, speed: number[] | null): Segment[] {
  const keys = spec.animations.find((a) => a.target === o.id)?.keyframes ?? []
  const out: Segment[] = []
  frames(spec).forEach((t, i) => {
    const pose = [...keys].reverse().find((k) => k.t <= t && k.pose)?.pose ?? o.pose ?? 'stand'
    const v = speed?.[i] ?? 0
    const clip = pose === 'sit' || pose === 'sleep' || v <= 0.15 ? CLIPS[pose] ?? CLIPS.stand : v > 2.5 || pose === 'run' ? CLIPS.run : CLIPS.walk
    if (out[out.length - 1]?.clip !== clip) out.push({ clip, start: t })
  })
  return out
}

async function buildObject(spec: Spec, o: SpecObject, b: Built) {
  const person = PEOPLE.test(o.type)
  let node: THREE.Object3D
  if (person) {
    const actor = await Actor.create(o.body, o.type === 'child', o.color ?? '#c8ccd2', heightOf(o))
    b.actors.set(o.id, actor)
    b.heights.set(o.id, heightOf(o))
    node = actor.root
    node.userData.blockingStudioCharacter = true
  } else {
    node = o.type === 'model' && o.src ? await importedModel(o.src) : buildProp(o)
  }
  node.name = o.id
  node.userData = { ...node.userData, hf_id: o.id, blockingStudioEntityName: o.name }
  node.position.fromArray(o.position)
  node.rotation.y = THREE.MathUtils.degToRad(o.rotation_y)
  node.visible = !o.hidden
  const moving = motion(spec, o)
  if (moving) b.motions.set(o.id, moving.motion)
  b.actors.get(o.id)?.setSegments(segments(spec, o, moving?.speed ?? null))
  b.nodes.set(o.id, node)
  b.content.add(node)
}

function addLights(spec: Spec, content: THREE.Group) {
  const lights = [...spec.lights]
  const total = lights.reduce((s, l) => s + (l.type === 'sun' ? l.intensity : l.intensity / 40), 0)
  if (total < 1.5) lights.push({ name: 'Fill', type: 'sun', color: '#9fb4ff', intensity: 1.9 - total, position: [-10, 14, 8], target: [0, 0, 0], auto: true })
  const reach = Math.max(...spec.ground.size) / 2
  let shadow = false
  lights.forEach((l, i) => {
    const light = l.type === 'point'
      ? new THREE.PointLight(l.color, l.intensity, 0, 2)
      : l.type === 'spot' ? new THREE.SpotLight(l.color, l.intensity, 0, Math.PI / 5, 0.4, 2) : new THREE.DirectionalLight(l.color, l.intensity)
    light.name = l.name
    light.userData = { hf_id: `light-${i + 1}`, blockingStudioEntityName: l.name }
    light.position.fromArray(l.position)
    if (light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight) {
      light.target.position.fromArray(l.target)
      content.add(light.target)
    }
    if (light instanceof THREE.DirectionalLight && !shadow) {
      shadow = true
      light.castShadow = true
      light.shadow.mapSize.set(2048, 2048)
      Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far: 400 })
    }
    content.add(light)
  })
  content.add(new THREE.HemisphereLight(spec.sky, spec.ground.color, 0.8))
}

export async function build(spec: Spec, aspect: number): Promise<Built> {
  const content = new THREE.Group()
  content.name = spec.title || 'Scene'
  const b: Built = { content, nodes: new Map(), actors: new Map(), cameras: new Map(), motions: new Map(), heights: new Map() }
  const ground = buildGround(spec.ground.size, spec.ground.color)
  ground.name = 'ground'
  ground.userData = { hf_id: 'ground' }
  content.add(ground)
  await Promise.all(spec.objects.map((o) => buildObject(spec, o, b)))
  for (const c of spec.cameras) {
    const cam = new THREE.PerspectiveCamera(c.fov, aspect, 0.05, 1000)
    cam.name = c.id
    cam.userData = { hf_id: c.id, blockingStudioEntityName: c.name, blockingStudioAspect: aspect }
    b.cameras.set(c.id, cam)
    content.add(cam)
  }
  addLights(spec, content)
  return b
}

function objectAt(b: Built, spec: Spec, id: string, t: number): V3 {
  const m = b.motions.get(id)
  if (!m) return spec.objects.find((o) => o.id === id)?.position ?? [0, 0, 0]
  const f = Math.min(m.position.length - 1, Math.max(0, t * FPS))
  const i = Math.floor(f)
  const a = m.position[i]
  const z = m.position[Math.min(i + 1, m.position.length - 1)]
  return a.map((v, j) => v + (z[j] - v) * (f - i)) as V3
}

export function cameraPose(b: Built, spec: Spec, c: SpecCamera, t: number): { position: V3; target: V3 } {
  const target = (look: V3 | string): V3 => {
    if (typeof look !== 'string') return look
    const p = objectAt(b, spec, look, t)
    return [p[0], p[1] + (b.heights.has(look) ? 1.3 * b.heights.get(look)! / 1.7 : 1), p[2]]
  }
  return { position: sample(c.keyframes, t, (k) => k.position), target: sample(c.keyframes, t, (k) => target(k.look_at)) }
}

export function seek(b: Built, spec: Spec, t: number) {
  for (const [id, m] of b.motions) {
    const node = b.nodes.get(id)!
    node.position.fromArray(objectAt(b, spec, id, t))
    node.quaternion.setFromAxisAngle(UP, m.yaw[Math.min(m.yaw.length - 1, Math.round(t * FPS))])
  }
  for (const actor of b.actors.values()) actor.at(t)
  for (const c of spec.cameras) {
    const cam = b.cameras.get(c.id)!
    const pose = cameraPose(b, spec, c, t)
    cam.position.fromArray(pose.position)
    cam.lookAt(new THREE.Vector3(...pose.target))
  }
}

export function clearSightlines(b: Built, spec: Spec) {
  const fixed = /character|person|human|child|house|building|wall|tower|plane|road|river|water|model/
  const animated = new Set(spec.animations.map((a) => a.target))
  const movable = spec.objects.filter((o) => !fixed.test(o.type) && !animated.has(o.id))
  const lines: [THREE.Vector3, THREE.Vector3][] = []
  frames(spec).forEach((t, i) => {
    if (i % 6) return
    const live = spec.shots.filter((s) => t >= s.start && t <= s.end).map((s) => s.camera)
    for (const c of spec.cameras.filter((c) => live.includes(c.id))) {
      const pose = cameraPose(b, spec, c, t)
      lines.push([new THREE.Vector3(...pose.position), new THREE.Vector3(...pose.target)])
    }
  })
  const ray = new THREE.Ray()
  for (const o of movable) {
    const g = b.nodes.get(o.id)!
    for (const [from, to] of lines) {
      const dir = to.clone().sub(from)
      const dist = dir.length()
      ray.set(from, dir.normalize())
      const box = new THREE.Box3().setFromObject(g)
      const hit = ray.intersectBox(box.clone().expandByScalar(0.3), new THREE.Vector3())
      if (!hit || hit.distanceTo(from) > dist - 0.4 || box.containsPoint(to)) continue
      const n = new THREE.Vector3(-dir.z, 0, dir.x).normalize()
      const off = g.position.clone().sub(from).dot(n)
      const size = box.getSize(new THREE.Vector3())
      g.position.addScaledVector(n, (Math.sign(off) || 1) * (Math.max(size.x, size.z) / 2 + 0.6) - off)
      o.position = g.position.toArray().map((v) => Math.round(v * 100) / 100) as V3
    }
  }
}
