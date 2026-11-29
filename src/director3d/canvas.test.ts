import { beforeEach, describe, expect, it } from 'vitest'

import { node } from '../__tests__/graph'
import { sizeFor } from '../canvas/layout'
import { useReel } from '../canvas/store'
import { sendShotToCanvas } from './canvas'
import type { Camera, Screenshot } from './model'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const at = (kind: 'director3d' | 'video', id: string, x: number, y: number) => ({ ...node(kind), id, position: { x, y }, measured: { width: 400, height: 400 } })

describe('sendShotToCanvas', () => {
  it('puts a captured shot on a free spot, clear of a node beside the director', () => {
    const blocker = at('video', 'v', 520, 0)
    useReel.setState({ nodes: [at('director3d', 'd', 0, 0), blocker] as never, edges: [] })
    const camera = { label: 'cam1' } as Camera
    const shot = { imageUrl: '/view?filename=s.png', label: 'shot-01' } as Screenshot
    const id = sendShotToCanvas('d', camera, shot, 16 / 9)!
    const placed = useReel.getState().nodes.find((n) => n.id === id)!
    const [w, h] = sizeFor(16 / 9)
    const { x, y } = placed.position
    const clear = x >= 520 + 400 || x + w <= 520 || y >= 400 || y + h <= 0
    expect(clear).toBe(true)
  })
})
