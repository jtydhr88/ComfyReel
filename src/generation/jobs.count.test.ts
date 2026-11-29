import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { kindNode, useReel } from '../canvas/store'
import { defaultSettings } from './settings'

const queued: { id: string; graph: Record<string, { class_type: string; inputs: Record<string, unknown> }> }[] = []
const finish = new Map<string, (files: string[]) => void>()
const fail = new Map<string, (e: Error) => void>()

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<(graph: never) => Promise<string>>(async (graph) => {
    const id = `p${queued.length + 1}`
    queued.push({ id, graph })
    return id
  }),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<(id: string) => Promise<string[]>>((id) => new Promise((resolve, reject) => { finish.set(id, resolve); fail.set(id, reject) })),
  targetHosts: () => ['local'],
}))

const { run } = await import('./jobs')

const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  queued.length = 0
  finish.clear()
  fail.clear()
  useReel.setState({ nodes: [], edges: [] })
})

const seeds = () => queued.map((q) => Object.values(q.graph).find((n) => n.class_type === 'RandomNoise')!.inputs.noise_seed)

describe('several videos per run', () => {
  it('queues every take at once with its own seed and keeps each result as its own version', async () => {
    const video = canvas(node('video', { model: 'minimax-h3', prompt: 'rain on a window', settings: { ...defaultSettings('video'), mode: 'text', count: 3, seed: 40 } }))
    await run(video.id)
    await settle()
    expect(queued).toHaveLength(3)
    expect(seeds()).toEqual([40, 41, 42])
    expect(kindNode(video.id, 'video')!.data.job).toMatchObject({ id: 'p1', queue: ['p2', 'p3'] })
    finish.get('p2')!(['/api/view?filename=b.mp4'])
    await settle()
    expect(kindNode(video.id, 'video')!.data.outputs).toEqual(['/api/view?filename=b.mp4'])
    expect(kindNode(video.id, 'video')!.data.job).toMatchObject({ id: 'p1', queue: ['p3'] })
    fail.get('p1')!(new Error('out of memory'))
    await settle()
    expect(kindNode(video.id, 'video')!.data).toMatchObject({ error: 'out of memory', job: { id: 'p3', queue: [] } })
    finish.get('p3')!(['/api/view?filename=c.mp4'])
    await settle()
    const done = kindNode(video.id, 'video')!.data
    expect(done.outputs).toEqual(['/api/view?filename=c.mp4', '/api/view?filename=b.mp4'])
    expect(done.job).toBeNull()
    expect(done.error).toBe('out of memory')
  })

  it('draws a fresh random seed for every take', async () => {
    const video = canvas(node('video', { model: 'minimax-h3', prompt: 'rain', settings: { ...defaultSettings('video'), mode: 'text', count: 4 } }))
    await run(video.id)
    expect(new Set(seeds()).size).toBe(4)
  })
})
