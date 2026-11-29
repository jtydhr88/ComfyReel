import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { kindNode, useReel } from '../canvas/store'

const waits: { id: string; resolve: (files: string[]) => void; reject: (e: Error) => void }[] = []

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<() => Promise<string>>(async () => 'p1'),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<(id: string) => Promise<string[]>>((id) => new Promise((resolve, reject) => { waits.push({ id, resolve, reject }) })),
  targetHosts: () => ['local'],
}))
vi.mock('../canvas/sync', () => ({ pull: async () => {}, flush: async () => {} }))

const { startJobs } = await import('./jobs')

beforeEach(() => {
  vi.useFakeTimers()
  waits.length = 0
  useReel.setState({ nodes: [], edges: [] })
})
afterEach(() => vi.useRealTimers())

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('jobs nobody follows', () => {
  it('follows a running job once, and again when its follower ended while the job is still on the node', async () => {
    const image = canvas(node('image', { prompt: 'a cat', job: { id: 'p1', started: 0, result: '9' } }))
    const stop = startJobs([])
    await tick(0)
    expect(waits.map((w) => w.id)).toEqual(['p1'])
    await tick(12000)
    expect(waits).toHaveLength(1)
    // the job leaves the node for a moment, which ends its follower, and is back afterwards
    useReel.getState().patch(image.id, { job: null })
    waits[0].reject(new Error('cancelled'))
    await tick(0)
    useReel.getState().patch(image.id, { job: { id: 'p1', started: 0, result: '9' } })
    await tick(6000)
    expect(waits).toHaveLength(2)
    waits[1].resolve(['/api/view?filename=cat.png'])
    await tick(0)
    expect(kindNode(image.id, 'image')!.data).toMatchObject({ job: null, outputs: ['/api/view?filename=cat.png'] })
    await tick(12000)
    expect(waits).toHaveLength(2)
    stop()
  })
})
