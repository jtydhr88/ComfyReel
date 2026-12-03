import { describe, expect, it } from 'vitest'

import { dragBox, ratioBox, shapeOf, WHOLE } from './cropBox'

describe('crop box', () => {
  it('centres a ratio box inside the picture', () => {
    expect(ratioBox('original', [1600, 900])).toEqual(WHOLE)
    expect(ratioBox('1:1', [1600, 900])).toEqual({ x: (1 - 900 / 1600) / 2, y: 0, w: 900 / 1600, h: 1 })
    expect(ratioBox('free', [1600, 900])).toBeNull()
  })

  it('keeps the ratio on corners, moves inside the picture and stops at the minimum size', () => {
    const k = shapeOf('1:1', [1000, 1000])
    const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }
    const corner = dragBox('se', { x: 0.6, y: 0.6 }, box, { x: 0.8, y: 0.7 }, k, [1000, 1000])
    expect([corner.x, corner.y]).toEqual([0.2, 0.2])
    expect(corner.w).toBeCloseTo(0.6)
    expect(corner.h).toBeCloseTo(0.6)
    expect(dragBox('move', { x: 0.4, y: 0.4 }, box, { x: 1, y: 1 }, null, [1000, 1000])).toEqual({ x: 0.6, y: 0.6, w: 0.4, h: 0.4 })
    expect(dragBox('e', { x: 0.6, y: 0.4 }, box, { x: 0, y: 0.4 }, k, [1000, 1000]).w).toBeCloseTo(0.032)
  })
})
