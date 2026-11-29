import { describe, expect, it } from 'vitest'

import { cropRect } from './videoEdit'

describe('video crop', () => {
  it('keeps the full height of a 9:16 cut from a 1344×768 frame', () => {
    expect(cropRect({ x: 0.34, y: 0, w: 432 / 1344, h: 1 }, 1344, 768)).toEqual({ x: 456, y: 0, w: 432, h: 768 })
  })

  it('gives even sides inside the frame', () => {
    const r = cropRect({ x: 0.7, y: 0.61, w: 0.301, h: 0.399 }, 1281, 721)
    expect(r.w % 2 + r.h % 2 + r.x % 2 + r.y % 2).toBe(0)
    expect(r.x + r.w).toBeLessThanOrEqual(1281)
    expect(r.y + r.h).toBeLessThanOrEqual(721)
  })
})
