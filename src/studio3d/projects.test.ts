import { afterEach, describe, expect, it, vi } from 'vitest'

import { serveReel } from '../__tests__/reelApi'
import { loadStudio } from './projects'

afterEach(() => vi.mocked(fetch).mockReset())

describe('loadStudio', () => {
  it('fills settings, messages and meta a studio file is missing', async () => {
    serveReel({ studios: { s1: { meta: { name: 'Street' }, config: { spec: null } } } })
    expect(await loadStudio('s1')).toEqual({
      meta: { id: 's1', name: 'Street', cover: '', created: 0, updated: 0 },
      config: { version: 1, settings: { aspect: '16:9', duration: 'auto' }, spec: null, messages: [] },
    })
  })

  it('keeps saved values and completes a partial spec', async () => {
    const meta = { id: 'old', name: 'Alley', cover: '/c.png', created: 5, updated: 9 }
    const objects = [{ id: 'car', name: 'Car', type: 'car', position: [0, 0, 0], rotation_y: 0 }]
    const config = { version: 1, settings: { aspect: '9:16', duration: 8 }, spec: { title: 'Alley', objects }, messages: [{ role: 'user', text: 'hi' }], pending: 'go' }
    serveReel({ studios: { s2: { meta, config } } })
    const studio = (await loadStudio('s2'))!
    expect(studio.meta).toEqual({ ...meta, id: 's2' })
    expect(studio.config).toMatchObject({ settings: { aspect: '9:16', duration: 8 }, messages: [{ role: 'user', text: 'hi' }], pending: 'go' })
    expect(studio.config.spec).toMatchObject({ title: 'Alley', objects, duration: 10, cameras: [{ id: 'cam1' }], shots: [{ camera: 'cam1' }] })
  })

  it('treats a missing studio as missing', async () => {
    serveReel()
    expect(await loadStudio('nope')).toBeNull()
  })
})
