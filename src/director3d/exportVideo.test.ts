import { describe, expect, it, vi } from 'vitest'

import { t } from '../platform/i18n'
import { useReel } from '../canvas/store'
import type { DirectorEngine } from './engine'
import { ExportError, recordAnimation, videoToCanvas } from './exportVideo'
import { newComposition } from './model'

const failure = { message: 'mp4_unsupported' }
vi.mock('../three/record', () => ({ frameCount: () => 1, recordCanvas: () => Promise.reject(new Error(failure.message)) }))
vi.mock('../platform/comfy/api', () => ({ uploadFile: () => Promise.reject(new Error('offline')) }))
vi.mock('./playback', () => ({ Playback: { of: () => ({ motions: { load: async () => {} }, seek: () => {} }) } }))

const engine = { applyComposition: () => {}, whenLoaded: async () => {}, shots: { prepare: async () => {} } } as unknown as DirectorEngine
const size = { width: 1280, height: 720 }

describe('export errors', () => {
  it('tells an unsupported encoder from a failed recording', async () => {
    await expect(recordAnimation(engine, newComposition('Main'), size, 30)).rejects.toEqual(new ExportError(t('d3t.mp4Unsupported')))
    failure.message = 'mp4_encode_failed'
    await expect(recordAnimation(engine, newComposition('Main'), size, 30)).rejects.toEqual(new ExportError(t('d3t.recordFailed')))
  })

  it('names a failed upload', async () => {
    useReel.setState({ nodes: [{ id: 'd', data: { name: 'Director' } }] } as never)
    const rec = { blob: new Blob(), duration: 1, ...size, reviewFrames: [] }
    await expect(videoToCanvas('d', rec)).rejects.toEqual(new ExportError(t('d3t.uploadFailed')))
  })
})
