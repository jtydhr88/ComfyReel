import { sortKeys, type CamKey, type Spec, type SpecCamera, type V3 } from './spec'

export const PATH_MOVES = ['arc-right', 'dolly-in', 'truck-left', 'crane-up', 'flyover', 'reveal-behind'] as const
export type PathMove = (typeof PATH_MOVES)[number]

const SECONDS: Record<PathMove, number> = { 'arc-right': 6, 'dolly-in': 6, 'truck-left': 7, 'crane-up': 8, flyover: 10, 'reveal-behind': 9 }

const r3 = (v: number[]): V3 => v.map((x) => Math.round(x * 1000) / 1000) as V3

function withKeys(spec: Spec, id: string, fn: (keys: CamKey[], c: SpecCamera) => CamKey[]): Spec {
  return { ...spec, cameras: spec.cameras.map((c) => (c.id === id ? { ...c, keyframes: sortKeys(fn(c.keyframes, c)) } : c)) }
}

export function addKey(spec: Spec, id: string, t: number, position: V3): Spec {
  return withKeys(spec, id, (keys) => {
    const near = keys.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a))
    const time = Math.round(t * 100) / 100
    return [...keys.filter((k) => Math.abs(k.t - time) > 0.05), { t: time, position: r3(position), look_at: near.look_at }]
  })
}

export const removeKey = (spec: Spec, id: string, index: number) => withKeys(spec, id, (keys) => (keys.length > 1 ? keys.filter((_, i) => i !== index) : keys))

export const patchKey = (spec: Spec, id: string, index: number, patch: Partial<CamKey>) => withKeys(spec, id, (keys) => keys.map((k, i) => (i === index
  ? { ...k, ...patch, ...(patch.position ? { position: r3(patch.position) } : {}) }
  : k)))

export const setLookAt = (spec: Spec, id: string, look: V3 | string) => withKeys(spec, id, (keys) => keys.map((k) => ({ ...k, look_at: look })))

export function applyMove(spec: Spec, id: string, move: PathMove, from: V3, focus: V3): Spec {
  const off = [from[0] - focus[0], from[2] - focus[2]]
  const dist = Math.max(1, Math.hypot(off[0], off[1]))
  const yaw = Math.atan2(off[0], off[1])
  const height = from[1]
  const at = (angle: number, d: number, y: number): V3 => r3([focus[0] + Math.sin(angle) * d, y, focus[2] + Math.cos(angle) * d])
  const side = (k: number): V3 => r3([from[0] + Math.cos(yaw) * k, height, from[2] - Math.sin(yaw) * k])
  const path: Record<PathMove, V3[]> = {
    'arc-right': [0, 1, 2, 3].map((i) => at(yaw + (i / 3) * (Math.PI / 2), dist, height)),
    'dolly-in': [at(yaw, dist * 1.6, height), at(yaw, dist * 0.6, height)],
    'truck-left': [side(dist * 0.4), side(-dist * 0.4)],
    'crane-up': [at(yaw, dist, Math.max(0.4, height - 1)), at(yaw, dist, height + Math.max(2, dist * 0.6))],
    flyover: [at(yaw, dist * 1.4, height + 3), at(yaw, 0.01, height + 5), at(yaw + Math.PI, dist * 1.4, height + 3)],
    'reveal-behind': [at(yaw + Math.PI, dist * 0.5, height), at(yaw + Math.PI * 0.6, dist * 0.9, height), at(yaw, dist * 1.2, height + 0.5)],
  }
  const points = path[move]
  const length = Math.min(SECONDS[move], spec.duration)
  const look = spec.cameras.find((c) => c.id === id)!.keyframes[0].look_at
  return withKeys(spec, id, () => points.map((position, i) => ({ t: Math.round((i / (points.length - 1)) * length * 100) / 100, position, look_at: look })))
}
