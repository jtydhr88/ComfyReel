import { beforeEach, describe, expect, it, vi } from 'vitest'

import { node } from '../__tests__/graph'
import { sizeFor } from '../canvas/layout'
import { useReel } from '../canvas/store'
import { coverDue, coverShot, sendShotToCanvas, unlinkPanorama } from './canvas'
import { panoramaOf, removePanorama } from './edit'
import type { DirectorEngine } from './engine'
import { newComposition, type Camera, type Screenshot } from './model'
import { starterComposition } from './ops'
import { scene, useDirector } from './store'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const at = (kind: 'director3d' | 'video' | 'image', id: string, x: number, y: number) => ({ ...node(kind), id, position: { x, y }, measured: { width: 400, height: 400 } })

describe('the panorama of a director', () => {
  it('unlinks only the panorama image and keeps the other inputs', () => {
    const pano = { ...at('image', 'p', -600, 0), data: { ...node('image').data, outputs: ['/view?filename=pano.png'], current: 0 } }
    const other = at('video', 'v', -600, 500)
    useReel.setState({ nodes: [at('director3d', 'd', 0, 0), pano, other] as never, edges: [{ id: 'e1', source: 'p', target: 'd' }, { id: 'e2', source: 'v', target: 'd' }] })
    unlinkPanorama('d')
    expect(useReel.getState().edges.map((e) => e.id)).toEqual(['e2'])
  })

  it('removes a panorama stored on the scene', () => {
    useReel.setState({ nodes: [at('director3d', 'd', 0, 0)] as never, edges: [] })
    const c = newComposition('Main')
    useDirector.getState().open('d', { ...c, environment: { ...c.environment, panoramaUrl: '/view?filename=old.png' } })
    expect(panoramaOf(scene(), 'd')).toBe('/view?filename=old.png')
    removePanorama('d')
    expect(panoramaOf(scene(), 'd')).toBe('')
  })
})

describe('the node cover', () => {
  it('is due for a changed scene and not for an empty one', () => {
    useReel.setState({ nodes: [at('director3d', 'd', 0, 0)] as never, edges: [] })
    expect(coverDue('d', starterComposition('Main'))).toBe(true)
    expect(coverDue('d', newComposition('Main'))).toBe(false)
  })

  it('is taken once a session, at the shot size of the scene aspect', async () => {
    useReel.setState({ nodes: [at('director3d', 'd', 0, 0)] as never, edges: [] })
    const renderImage = vi.fn<(from: unknown, width: number, height: number) => Promise<Blob>>(() => Promise.resolve(new Blob(['x'])))
    const engine = () => ({ whenLoaded: () => Promise.resolve(), shots: { image: renderImage } }) as unknown as DirectorEngine
    const session = engine()
    const c = { ...starterComposition('Main'), aspectRatio: 9 / 16 }
    await coverShot(session, 'd', c, 'cam')
    expect(renderImage).toHaveBeenCalledWith('cam', 720, 1280)
    expect(coverShot(session, 'd', c, 'cam')).toBeNull()
    expect(coverShot(engine(), 'd', newComposition('Main'), 'cam')).toBeNull()
  })
})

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
