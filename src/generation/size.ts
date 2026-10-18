import { ratioOf } from './models'
import type { ImageSettings } from './settings'
import { fitArea } from '../platform/snap'

const AREA: Record<string, number> = { '1K': 1024 * 1024, '2K': 2048 * 2048, '4K': 2048 * 2048 }
const H3_AREA = 1344 * 768

export function imageSize({ ratio, resolution, size }: Pick<ImageSettings, 'ratio' | 'resolution' | 'size'>): [number, number] {
  if (size) return size
  return fitArea(ratioOf(ratio), AREA[resolution] ?? AREA['1K'], 16)
}

export function videoSize(r: number, area = H3_AREA): [number, number] {
  return fitArea(r, area, 32)
}
