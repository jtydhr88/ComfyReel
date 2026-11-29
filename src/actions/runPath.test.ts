import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { nodeById, useReel } from '../canvas/store'
import { EMPTY, OBJECT_INFO, SCALE, SOUND, TWO_OUTPUTS } from './fixtures/defs'
import { setRuntimeOps } from '../tools/ops'
import { actionOpDef } from './ops'
import { useActions } from './store'

const queued: { id: string; graph: Record<string, { class_type: string; inputs: Record<string, unknown> }> }[] = []
const histories = new Map<string, (outputs: Record<string, unknown>) => void>()
const uploads: string[] = []

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<(graph: never) => Promise<string>>(async (graph) => {
    const id = `p${queued.length + 1}`
    queued.push({ id, graph })
    return id
  }),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<() => Promise<string[]>>(() => new Promise(() => {})),
  waitForOutput: vi.fn<(id: string, pick: (outputs: Record<string, unknown>) => unknown) => Promise<unknown>>((id, pick) => new Promise((resolve) => {
    histories.set(id, (outputs) => resolve(pick(outputs)))
  })),
  targetHosts: () => ['local'],
}))
vi.mock('../canvas/sync', () => ({ pull: async () => {}, flush: async () => {} }))

const { run } = await import('../generation/jobs')
const { deriveOp } = await import('../canvas/derive')

const view = (name: string, type = 'output', subfolder = 'comfyreel') => `/api/view?filename=${name}&subfolder=${subfolder}&type=${type}`
const saved = (name: string, subfolder = 'comfyreel', type = 'output') => ({ filename: name, subfolder, type })
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  queued.length = 0
  histories.clear()
  uploads.length = 0
  useActions.setState({ list: [SCALE, EMPTY, TWO_OUTPUTS] })
  setRuntimeOps([SCALE, EMPTY, TWO_OUTPUTS].map(actionOpDef))
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin)
    if (url.pathname === '/api/object_info') return Response.json(OBJECT_INFO)
    if (url.pathname === '/api/view') return new Response(new Blob([url.searchParams.get('filename')!]))
    if (url.pathname === '/api/upload/image') {
      const bytes = await ((init!.body as FormData).get('image') as Blob).text()
      uploads.push(bytes)
      return Response.json({ name: `kept-${bytes}`, subfolder: 'comfyreel', type: 'input' })
    }
    return Response.json({ ok: true })
  })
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
    histories.get('p1')!({ 3: { images: [saved('inv.png')] }, 5: { images: [saved('s1.png'), saved('s2.png')] } })
    await settle()
    expect(nodeById(custom.id)!.data).toMatchObject({ job: null, outputs: [view('inv.png')], extras: { [view('inv.png')]: { images: [view('s1.png'), view('s2.png')] } } })
  })

  it('runs a model action from an image node with the params set in its settings', async () => {
    const image = canvas(node('image', { model: 'action:empty1', values: { cio_1_width: 512 } }))
    await run(image.id)
    await settle()
    expect(queued[0].graph['1']).toMatchObject({ class_type: 'EmptyImage', inputs: { width: 512, color: 0 } })
    histories.get('p1')!({ 2: { images: [saved('solid.png')] } })
    await settle()
    expect(nodeById(image.id)!.data.outputs).toEqual([view('solid.png')])
  })

  it('reads results under a custom node key and keeps temp files where a restart does not clear them', async () => {
    const custom = canvas(node('custom', { action: 'two1' }, 300), [node('image', { outputs: [view('cat.png')] })])
    await run(custom.id)
    await settle()
    histories.get('p1')!({
      3: { spektrafilm_result: [{ ...saved('film_00001_.png', '', 'temp'), metadata: { kind: 'image', width: 162, height: 384 } }], spektrafilm_live: [':3'] },
      5: { images: [saved('small.png')] },
    })
    await settle()
    await settle()
    expect(uploads).toEqual(['film_00001_.png'])
    const kept = view('kept-film_00001_.png', 'input')
    expect(nodeById(custom.id)!.data).toMatchObject({ job: null, error: '', outputs: [kept], extras: { [kept]: { images: [view('small.png')] } } })
  })

  it('keeps a temp audio preview of a model action', async () => {
    useActions.setState({ list: [...useActions.getState().list, SOUND] })
    setRuntimeOps([SCALE, EMPTY, TWO_OUTPUTS, SOUND].map(actionOpDef))
    const custom = canvas(node('custom', { action: 'sound1' }))
    await run(custom.id)
    await settle()
    histories.get('p1')!({ 2: { audio: [saved('ComfyUI_temp_rexsn_00001.flac', '', 'temp')] } })
    await settle()
    await settle()
    expect(uploads).toEqual(['ComfyUI_temp_rexsn_00001.flac'])
    expect(nodeById(custom.id)!.data.outputs).toEqual([view('kept-ComfyUI_temp_rexsn_00001.flac', 'input')])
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
