import { describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'

const handlers: Record<string, (d: unknown) => void> = {}
let answer: (id: string) => void = () => {}

vi.mock('../platform/comfy/ws', () => ({
  PREVIEW: 'b_preview',
  onComfyEvent: (type: string, handler: (d: unknown) => void) => { handlers[type] = handler; return () => {} },
}))
vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<() => Promise<string>>(() => new Promise((resolve) => { answer = resolve })),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<() => Promise<string[]>>(() => new Promise(() => {})),
  targetHosts: () => ['local'],
}))
vi.mock('../canvas/sync', () => ({ pull: async () => {}, flush: async () => {} }))

const { runBuilt, startJobs, useExecuting, usePrepared } = await import('./jobs')

describe('events ahead of the queue answer', () => {
  it('are handled once the prompt id is known', async () => {
    const stop = startJobs([])
    const image = canvas(node('image'))
    const graph = { a: { class_type: 'LoadImage', inputs: {} }, b: { class_type: 'ImageScale', inputs: { image: ['a', 0] } } }
    const queued = runBuilt(image.id, { graph, result: 'b' })
    // ComfyUI has started the job; the answer with its id is still on the way
    handlers.execution_cached({ prompt_id: 'p9', nodes: ['a'] })
    handlers.progress_state({ prompt_id: 'p9', nodes: { b: { state: 'running', value: 0 } } })
    handlers.executing({ prompt_id: 'p9', node: 'b' })
    expect(useExecuting.getState().p9).toBeUndefined()
    answer('p9')
    await queued
    expect(useExecuting.getState().p9).toBe(true)
    expect(usePrepared.getState().p9).toBe(0.5)
    stop()
  })
})
