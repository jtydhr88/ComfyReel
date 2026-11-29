import { annotated, type PromptGraph } from '../platform/comfy/api'

export const DIRECT_REFS = 8
const CELL = 768
const COLUMNS = 3
export const MAX_REF_IMAGES = DIRECT_REFS + COLUMNS * COLUMNS

export const collageSlot = (count: number) => (count > DIRECT_REFS + 1 ? DIRECT_REFS : -1)

export function refTag(i: number, count: number): string {
  if (collageSlot(count) < 0 || i < DIRECT_REFS) return `<Picture ${i + 1}>`
  return `panel ${i - DIRECT_REFS + 1} of the collage <Picture ${DIRECT_REFS + 1}> (panels are numbered left to right, top to bottom)`
}

const stitch = (image1: unknown, image2: unknown, direction: string) => ({
  class_type: 'ImageStitch', inputs: { image1, image2, direction, match_image_size: true, spacing_width: 16, spacing_color: 'white' },
})

export function refCollage(g: PromptGraph, images: string[]): [string, number] {
  const cells = images.map((src, i): [string, number] => {
    g[`xl${i}`] = { class_type: 'LoadImage', inputs: { image: annotated(src) } }
    g[`xp${i}`] = { class_type: 'ResizeAndPadImage', inputs: { image: [`xl${i}`, 0], target_width: CELL, target_height: CELL, padding_color: 'white', interpolation: 'lanczos' } }
    return [`xp${i}`, 0]
  })
  const columns = cells.length <= 4 ? 2 : COLUMNS
  const rows: [string, number][] = []
  for (let r = 0; r * columns < cells.length; r++) {
    const row = cells.slice(r * columns, (r + 1) * columns)
    rows.push(row.reduce((left, cell, c) => {
      g[`xr${r}_${c}`] = stitch(left, cell, 'right')
      return [`xr${r}_${c}`, 0]
    }))
  }
  return rows.reduce((top, row, r) => {
    g[`xd${r}`] = stitch(top, row, 'down')
    return [`xd${r}`, 0]
  })
}
