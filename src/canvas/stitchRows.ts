export interface Box { x: number; y: number; w: number; h: number }

export function stitchRows(sizes: [number, number][], cols: number, long: number): { width: number; height: number; boxes: Box[] } {
  const aspects = sizes.map(([w, h]) => w / h)
  const rows = Array.from({ length: Math.ceil(sizes.length / cols) }, (_, r) => aspects.slice(r * cols, (r + 1) * cols))
  const sums = rows.map((row) => row.reduce((a, b) => a + b, 0))
  const tall = sums.reduce((a, s) => a + 1 / s, 0)
  const width = long / Math.max(1, tall)
  let top = 0
  const boxes = rows.flatMap((row, r) => {
    const [y, bottom] = [Math.round(top), Math.round(top += width / sums[r])]
    let left = 0
    return row.map((aspect) => {
      const [x, right] = [Math.round(left), Math.round(left += (aspect / sums[r]) * width)]
      return { x, y, w: right - x, h: bottom - y }
    })
  })
  return { width: Math.round(width), height: Math.round(top), boxes }
}
