import { describe, expect, it } from 'vitest'

import { stitchRows } from './stitchRows'

const [tall, wide]: [number, number][] = [[1080, 1177], [736, 414]]

describe('stitchRows', () => {
  it('joins one row at equal height, as wide as the long side', () => {
    expect(stitchRows([tall, wide], 2, 2048)).toEqual({
      width: 2048,
      height: 760,
      boxes: [{ x: 0, y: 0, w: 697, h: 760 }, { x: 697, y: 0, w: 1351, h: 760 }],
    })
  })

  it('stacks one column at equal width, as tall as the long side', () => {
    const { width, height, boxes } = stitchRows([tall, wide], 1, 2048)
    expect([width, height]).toEqual([1239, 2048])
    expect(boxes).toEqual([{ x: 0, y: 0, w: 1239, h: 1351 }, { x: 0, y: 1351, w: 1239, h: 697 }])
  })

  it('makes a shorter last row as wide as the others', () => {
    const { width, height, boxes } = stitchRows([[100, 100], [300, 100], [400, 100]], 2, 4096)
    expect([width, height]).toEqual([4096, 2048])
    expect(boxes).toEqual([{ x: 0, y: 0, w: 1024, h: 1024 }, { x: 1024, y: 0, w: 3072, h: 1024 }, { x: 0, y: 1024, w: 4096, h: 1024 }])
  })
})
