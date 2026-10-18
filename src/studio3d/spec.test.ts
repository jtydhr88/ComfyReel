import { describe, expect, it } from 'vitest'

import { emptySpec, keepApart, normalize, sample, shotAt, vec, type Spec } from './spec'

describe('vec', () => {
  it('reads numeric triples and falls back per component', () => {
    expect(vec([1, '2', null], [9, 9, 9])).toEqual([1, 2, 9])
    expect(vec('nope', [1, 1, 1])).toEqual([1, 1, 1])
  })
})

describe('normalize', () => {
  it('fills defaults for an empty spec', () => {
    const spec = normalize({}, 'auto')
    expect(spec.duration).toBe(10)
    expect(spec.cameras).toHaveLength(1)
    expect(spec.shots).toEqual([{ camera: 'cam1', start: 0, end: 10 }])
    expect(spec.lights[0].type).toBe('sun')
  })

  it('clamps auto duration and keeps a fixed one', () => {
    expect(normalize({ duration: 500 }, 'auto').duration).toBe(60)
    expect(normalize({ duration: 1 }, 'auto').duration).toBe(3)
    expect(normalize({ duration: 500 }, 7).duration).toBe(7)
  })

  it('slugs and dedupes object ids and drops animations for unknown targets', () => {
    const spec = normalize({ objects: [{ id: 'a b!', type: 'Box' }, { id: 'ab' }], animations: [{ target: 'ab_', keyframes: [{ t: 2 }, { t: 1 }] }, { target: 'zz', keyframes: [{ t: 0 }] }] }, 5)
    expect(spec.objects.map((o) => [o.id, o.type])).toEqual([['ab', 'box'], ['ab_', 'box']])
    expect(spec.animations).toHaveLength(1)
    expect(spec.animations[0].keyframes.map((k) => k.t)).toEqual([1, 2])
  })

  it('validates colors, light types and camera fov', () => {
    const spec = normalize({ sky: 'red', lights: [{ type: 'spotlight', color: 'abcdef' }], cameras: [{ id: 'c', fov: 200, keyframes: [{ t: 0, look_at: 'hero' }] }] }, 5)
    expect(spec.sky).toBe('#9ec9ea')
    expect(spec.lights[0]).toMatchObject({ type: 'spot', color: '#abcdef', intensity: 20 })
    expect(spec.cameras[0].fov).toBe(90)
    expect(spec.cameras[0].keyframes[0].look_at).toBe('hero')
  })

  it('drops shots for unknown cameras and clips them to the duration', () => {
    const spec = normalize({ cameras: [{ id: 'c', keyframes: [{ t: 0 }] }], shots: [{ camera: 'x', start: 0, end: 2 }, { camera: 'c', start: 3, end: 99 }, { camera: 'c', start: -1, end: 3 }] }, 8)
    expect(spec.shots).toEqual([{ camera: 'c', start: 0, end: 3 }, { camera: 'c', start: 3, end: 8 }])
  })
})

describe('sample', () => {
  const keys = [{ t: 0, v: 0 }, { t: 2, v: 10 }]

  it('holds the ends and eases in between', () => {
    expect(sample(keys, -1, (k) => k.v)).toBe(0)
    expect(sample(keys, 5, (k) => k.v)).toBe(10)
    expect(sample(keys, 1, (k) => k.v)).toBe(5)
    expect(sample(keys, 0.5, (k) => k.v)).toBeLessThan(2.5)
  })

  it('interpolates vectors per component', () => {
    expect(sample([{ t: 0, p: [0, 0, 0] }, { t: 1, p: [2, 4, 6] }], 0.5, (k) => k.p)).toEqual([1, 2, 3])
  })
})

describe('shotAt', () => {
  it('finds the active shot and falls back to the last one', () => {
    const spec: Spec = { ...emptySpec('x'), shots: [{ camera: 'a', start: 0, end: 2 }, { camera: 'b', start: 2, end: 4 }] }
    expect(shotAt(spec, 1)).toBe('a')
    expect(shotAt(spec, 2)).toBe('b')
    expect(shotAt(spec, 9)).toBe('b')
  })
})

describe('keepApart', () => {
  it('stops a walking person before another person', () => {
    const spec = normalize({
      objects: [{ id: 'a', type: 'character', position: [0, 0, 0] }, { id: 'b', type: 'person', position: [5, 0, 0] }],
      animations: [{ target: 'a', keyframes: [{ t: 0, position: [0, 0, 0] }, { t: 1, position: [5, 0, 0] }] }],
      cameras: [{ id: 'c', keyframes: [{ t: 0, position: [0, 1.6, 50] }] }],
    }, 5)
    keepApart(spec)
    const end = spec.animations[0].keyframes[1].position!
    expect(Math.hypot(end[0] - 5, end[2])).toBeGreaterThanOrEqual(1)
    expect(end[0]).toBeGreaterThan(3.5)
  })
})
