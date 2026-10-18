export type V3 = [number, number, number]

export interface SpecObject { id: string; name: string; type: string; position: V3; rotation_y: number; size?: V3; color?: string; pose?: string; body?: string; src?: string; hidden?: boolean }
interface Key { t: number; position?: V3; rotation_y?: number; pose?: string }
interface Anim { target: string; keyframes: Key[] }
interface SpecLight { name: string; type: 'sun' | 'point' | 'spot'; color: string; intensity: number; position: V3; target: V3; auto?: boolean }
export interface CamKey { t: number; position: V3; look_at: V3 | string }
export interface SpecCamera { id: string; name: string; fov: number; keyframes: CamKey[] }
interface Shot { camera: string; start: number; end: number }

export interface Spec {
  title: string
  duration: number
  sky: string
  ground: { size: [number, number]; color: string }
  objects: SpecObject[]
  animations: Anim[]
  lights: SpecLight[]
  cameras: SpecCamera[]
  shots: Shot[]
}

export const PEOPLE = /character|person|human|child/

const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d)
export const vec = (v: unknown, d: V3 = [0, 0, 0]): V3 => (Array.isArray(v) && v.length >= 3 ? [num(v[0], d[0]), num(v[1], d[1]), num(v[2], d[2])] : d)
const slug = (s: unknown, fallback: string) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '').replace(/[^\w-]/g, '').slice(0, 40) || fallback
const hex = (s: unknown, d: string) => (/^#?[0-9a-f]{6}$/i.test(String(s)) ? `#${String(s).replace('#', '')}` : d)

export function emptySpec(title: string): Spec {
  return {
    title,
    duration: 10,
    sky: '#7d8590',
    ground: { size: [60, 60], color: '#9a9ea3' },
    objects: [],
    animations: [],
    lights: [{ name: 'Sun', type: 'sun', color: '#ffffff', intensity: 2.4, position: [8, 14, 6], target: [0, 0, 0] }],
    cameras: [{ id: 'cam1', name: 'Camera 1', fov: 45, keyframes: [{ t: 0, position: [0, 1.6, 10], look_at: [0, 1, 0] }] }],
    shots: [{ camera: 'cam1', start: 0, end: 10 }],
  }
}

export function normalize(raw: any, duration: number | 'auto'): Spec {
  const d = duration === 'auto' ? Math.min(60, Math.max(3, num(raw.duration, 10))) : duration
  const used = new Set<string>()
  const unique = (id: string) => {
    while (used.has(id)) id += '_'
    used.add(id)
    return id
  }
  const objects: SpecObject[] = (Array.isArray(raw.objects) ? raw.objects : []).map((o: any, i: number) => ({
    ...o,
    id: unique(slug(o.id, `obj${i}`)),
    name: String(o.name ?? o.id ?? `obj${i}`),
    type: String(o.type ?? 'box').toLowerCase(),
    position: vec(o.position),
    rotation_y: num(o.rotation_y, 0),
    ...(o.size ? { size: vec(o.size, [1, 1, 1]) } : {}),
  }))
  const ids = new Set(objects.map((o) => o.id))
  const animations: Anim[] = (Array.isArray(raw.animations) ? raw.animations : [])
    .filter((a: any) => ids.has(a.target) && Array.isArray(a.keyframes) && a.keyframes.length)
    .map((a: any) => ({ target: a.target, keyframes: sortKeys(a.keyframes.map((k: any) => ({ ...k, t: num(k.t, 0), ...(k.position ? { position: vec(k.position) } : {}) }))) }))
  const lights: SpecLight[] = (Array.isArray(raw.lights) && raw.lights.length ? raw.lights : emptySpec('').lights).map((l: any, i: number) => {
    const kind = String(l.type).toLowerCase()
    const type = kind.includes('spot') ? 'spot' : kind.includes('point') ? 'point' : 'sun'
    return {
      name: String(l.name ?? `Light ${i + 1}`),
      type,
      color: hex(l.color, '#ffffff'),
      intensity: num(l.intensity, type === 'sun' ? 2 : 20),
      position: vec(l.position, [6, 10, 6]),
      target: vec(l.target),
    }
  })
  const cameras: SpecCamera[] = (Array.isArray(raw.cameras) ? raw.cameras : [])
    .filter((c: any) => Array.isArray(c.keyframes) && c.keyframes.length)
    .map((c: any, i: number) => ({
      id: unique(slug(c.id, `cam${i + 1}`)),
      name: String(c.name ?? c.id ?? `cam${i + 1}`),
      fov: Math.min(90, Math.max(10, num(c.fov, 45))),
      keyframes: sortKeys(c.keyframes.map((k: any) => ({ t: num(k.t, 0), position: vec(k.position, [0, 1.6, 10]), look_at: typeof k.look_at === 'string' ? k.look_at : vec(k.look_at, [0, 1, 0]) }))),
    }))
  if (!cameras.length) cameras.push({
    id: unique('cam1'),
    name: 'Camera 1',
    fov: 45,
    keyframes: [{ t: 0, position: [0, 1.6, 12], look_at: [0, 1, 0] }, { t: d, position: [0, 1.6, 8], look_at: [0, 1, 0] }],
  })
  const camIds = new Set(cameras.map((c) => c.id))
  let shots: Shot[] = (Array.isArray(raw.shots) ? raw.shots : [])
    .filter((s: any) => camIds.has(s.camera))
    .map((s: any) => ({ camera: s.camera, start: Math.max(0, num(s.start, 0)), end: Math.min(d, num(s.end, d)) }))
    .filter((s: Shot) => s.end > s.start)
    .sort((a: Shot, b: Shot) => a.start - b.start)
  if (!shots.length) shots = [{ camera: cameras[0].id, start: 0, end: d }]
  const size = Array.isArray(raw.ground?.size) ? raw.ground.size : [60, 60]
  return {
    title: String(raw.title ?? '').slice(0, 60),
    duration: d,
    sky: hex(raw.sky, '#9ec9ea'),
    ground: { size: [Math.max(10, num(size[0], 60)), Math.max(10, num(size[1], 60))], color: hex(raw.ground?.color, '#8a8f86') },
    objects,
    animations,
    lights,
    cameras,
    shots,
  }
}

export const sortKeys = <K extends { t: number }>(keys: K[]) => [...keys].sort((a, b) => a.t - b.t)

const smooth = (x: number) => x * x * (3 - 2 * x)

export function sample<K extends { t: number }, T extends number | number[]>(keys: K[], t: number, get: (k: K) => T): T {
  if (t <= keys[0].t) return get(keys[0])
  for (let i = 1; i < keys.length; i++) {
    if (t > keys[i].t) continue
    const a: number | number[] = get(keys[i - 1])
    const b: number | number[] = get(keys[i])
    const u = smooth((t - keys[i - 1].t) / Math.max(1e-6, keys[i].t - keys[i - 1].t))
    const mix = (x: number, y: number) => x + (y - x) * u
    return (Array.isArray(a) ? a.map((x, j) => mix(x, (b as number[])[j])) : mix(a, b as number)) as T
  }
  return get(keys[keys.length - 1])
}

export const shotAt = (spec: Spec, t: number) => (spec.shots.find((s) => t >= s.start && t < s.end) ?? spec.shots[spec.shots.length - 1]).camera

export function keepApart(spec: Spec) {
  const still = new Map(spec.objects.map((o) => [o.id, o.position]))
  const people = spec.objects.filter((o) => PEOPLE.test(o.type)).map((o) => o.id)
  const tracks = new Map(spec.animations.map((a) => [a.target, a.keyframes]))
  const at = (id: string, t: number): V3 => {
    const keys = tracks.get(id)
    return keys ? sample(keys, t, (k) => k.position ?? still.get(id)!) : still.get(id)!
  }
  for (const a of spec.animations) {
    if (!people.includes(a.target)) continue
    const keys = a.keyframes
    for (let i = 1; i < keys.length; i++) {
      const p = keys[i].position
      if (!p) continue
      const prev = keys[i - 1].position ?? still.get(a.target)!
      const blockers: [V3, number][] = [
        ...people.filter((id) => id !== a.target).map((id) => [at(id, keys[i].t), 1] as [V3, number]),
        ...spec.cameras.map((c) => [sample(c.keyframes, keys[i].t, (k) => k.position), 1.2] as [V3, number]),
      ]
      const clear = (q: V3) => blockers.every(([o, min]) => Math.hypot(q[0] - o[0], q[2] - o[2]) >= min)
      for (let s = 1; s >= 0; s -= 0.01) {
        const q: V3 = [prev[0] + (p[0] - prev[0]) * s, p[1], prev[2] + (p[2] - prev[2]) * s]
        if (clear(q) || s < 0.01) {
          keys[i].position = q
          break
        }
      }
    }
  }
}
