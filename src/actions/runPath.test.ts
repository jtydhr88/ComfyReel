import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { nodeById, useReel } from '../canvas/store'
import { EMPTY, OBJECT_INFO, SCALE, TWO_OUTPUTS } from './fixtures/defs'
import { setRuntimeOps } from '../tools/ops'
import { actionOpDef } from './ops'
import { useActions } from './store'

const queued: { id: string; graph: Record<string, { class_type: string; inputs: Record<string, unknown> }> }[] = []
const results = new Map<string, (found: Record<string, string[]>) => void>()

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<(graph: never) => Promise<string>>(async (graph) => {
    const id = `p${queued.length + 1}`
    queued.push({ id, graph })
    return id
  }),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<() => Promise<string[]>>(() => new Promise(() => {})),
  waitForResults: vi.fn<(id: string) => Promise<Record<string, string[]>>>((id) => new Promise((resolve) => { results.set(id, resolve) })),
  targetHosts: () => ['local'],
}))
vi.mock('../canvas/sync', () => ({ pull: async () => {}, flush: async () => {} }))

const { run } = await import('../generation/jobs')
const { deriveOp } = await import('../canvas/derive')

const view = (name: string) => `/api/view?filename=${name}&subfolder=comfyreel&type=output`
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  queued.length = 0
  results.clear()
  useActions.setState({ list: [SCALE, EMPTY, TWO_OUTPUTS] })
  setRuntimeOps([SCALE, EMPTY, TWO_OUTPUTS].map(actionOpDef))
  vi.mocked(fetch).mockImplementation(async (input) => (new URL(input instanceof Request ? input.url : input, location.origin).pathname === '/api/object_info'
    ? Response.json(OBJECT_INFO)
    : Response.json({ ok: true })))
})

describe('running an action', () => {
  it('queues a custom node and keeps every exposed output of the run', async () => {
    const source = node('image', { outputs: [view('cat.png')] })
    const custom = canvas(node('custom', { action: 'two1' }, 300), [source])
    await run(custom.id)
    await settle()
    expect(queued).toHaveLength(1)
    expect(queued[0].graph['1'].inputs.image).toBe('comfyreel/cat.png [output]')
    expect(nodeById(custom.id)!.data.job).toMatchObject({ result: '3', outputs: [{ node: '3', kind: 'image' }, { node: '5', kind: 'images' }] })
    results.get('p1')!({ 3: [view('inv.png')], 5: [view('s1.png'), view('s2.png')] })
    await settle()
    expect(nodeById(custom.id)!.data).toMatchObject({ job: null, outputs: [view('inv.png')], extras: { [view('inv.png')]: { images: [view('s1.png'), view('s2.png')] } } })
  })

  it('runs a model action from an image node with the params set in its settings', async () => {
    const image = canvas(node('image', { model: 'action:empty1', values: { cio_1_width: 512 } }))
    await run(image.id)
    await settle()
    expect(queued[0].graph['1']).toMatchObject({ class_type: 'EmptyImage', inputs: { width: 512, color: 0 } })
    results.get('p1')!({ 2: [view('solid.png')] })
    await settle()
    expect(nodeById(image.id)!.data.outputs).toEqual([view('solid.png')])
  })

  it('runs a tool action as a node derived from its source, like a built-in tool', async () => {
    const source = canvas(node('image', { outputs: [view('cat.png')] }))
    const id = deriveOp(source, { type: 'action:scale1', values: { cio_2_scale_by: 3 } }, 'Half size', 'image', true)
    await settle()
    await settle()
    expect(nodeById(id)).toMatchObject({ type: 'image', data: { name: 'Half size' } })
    expect(useReel.getState().edges.some((e) => e.source === source.id && e.target === id)).toBe(true)
    expect(queued[0].graph['2'].inputs).toMatchObject({ scale_by: 3, image: ['1', 0] })
    expect(queued[0].graph['1'].inputs.image).toBe('comfyreel/cat.png [output]')
  })
})
