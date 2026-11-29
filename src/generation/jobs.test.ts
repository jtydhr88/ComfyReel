import { describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { cancel, run, startJobs, type JobKind } from './jobs'
import { nodeById } from '../canvas/store'
import { clientReady, socketState } from '../platform/comfy/ws'

const kind = (): JobKind => ({
  prefix: 'test-',
  owns: (n) => n.data.name === 'owned',
  run: vi.fn<JobKind['run']>(async () => {}),
  stop: vi.fn<JobKind['stop']>(),
  resume: vi.fn<JobKind['resume']>(),
  sweep: vi.fn<JobKind['sweep']>(),
})

describe('startJobs', () => {
  it('opens the socket only while started, once the tab owns its client id', async () => {
    expect(socketState()).toBe(WebSocket.CLOSED)
    const stop = startJobs([])
    await clientReady
    await Promise.resolve()
    expect(socketState()).not.toBe(WebSocket.CLOSED)
    stop()
    expect(socketState()).toBe(WebSocket.CLOSED)
  })

  it('hands owned nodes and their jobs to the registered kind', async () => {
    const owned = canvas(node('image', { name: 'owned', prompt: 'a cat', job: { id: 'test-1', started: 0, result: '' } }))
    const k = kind()
    const stop = startJobs([k])
    expect(k.sweep).toHaveBeenCalled()
    expect(k.resume).toHaveBeenCalledWith(owned)
    await cancel(owned.id)
    expect(k.stop).toHaveBeenCalledWith(owned)
    expect(nodeById(owned.id)?.data.job).toBeNull()
    await run(owned.id)
    expect(k.run).toHaveBeenCalledWith(owned.id)
    stop()
  })
})
