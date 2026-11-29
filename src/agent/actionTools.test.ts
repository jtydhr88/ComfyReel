import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import type { ActionDef } from '../actionkit/types'
import { BLEND, EMPTY, OBJECT_INFO, SCALE } from '../actions/fixtures/defs'
import scaleGraph from '../actions/fixtures/scale.api.json'
import { actionOpDef } from '../actions/ops'
import { useActions } from '../actions/store'
import { nodeById, upstream, useReel } from '../canvas/store'
import { setRuntimeOps } from '../tools/ops'

const queued: unknown[] = []

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: vi.fn<(graph: never) => Promise<string>>(async (graph) => {
    queued.push(graph)
    return `p${queued.length}`
  }),
  interrupt: vi.fn<() => Promise<void>>(async () => {}),
  waitForFiles: vi.fn<() => Promise<string[]>>(() => new Promise(() => {})),
  waitForResults: vi.fn<() => Promise<Record<string, string[]>>>(() => new Promise(() => {})),
  targetHosts: () => ['local'],
}))
vi.mock('../canvas/sync', () => ({ pull: async () => {}, flush: async () => {} }))

const command = async (name: string, args: Record<string, unknown>) => (await import(`./commands/${name}.ts`)).default(args)
const view = (name: string) => `/api/view?filename=${name}&subfolder=comfyreel&type=output`
const settle = () => new Promise((r) => setTimeout(r, 0))
const saved: ActionDef[] = []

beforeEach(() => {
  queued.length = 0
  saved.length = 0
  useActions.setState({ list: [SCALE, EMPTY, BLEND] })
  setRuntimeOps([SCALE, EMPTY, BLEND].map(actionOpDef))
  useReel.setState({ nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } })
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    if (path === '/api/object_info') return Response.json(OBJECT_INFO)
    if (init?.method === 'PUT' && typeof init.body === 'string') saved.push(JSON.parse(init.body))
    return Response.json({ ok: true })
  })
})

describe('custom action agent tools', () => {
  it('lists the actions with their inputs, params and where they show', async () => {
    const { actions } = await command('list_actions', {})
    expect(actions.map((a: { id: string; surface: string }) => [a.id, a.surface])).toEqual([['scale1', 'tool'], ['empty1', 'model'], ['blend1', 'node']])
    expect(actions[0]).toMatchObject({ tool: 'action:scale1', inputs: [{ label: 'Picture', kind: 'image', required: true }], params: [{ label: 'Scale', type: 'FLOAT' }] })
  })

  it('runs a two-input action as a custom node fed by the given nodes', async () => {
    const [a, b] = [node('image', { outputs: [view('a.png')] }), node('image', { outputs: [view('b.png')] }, 200)]
    useReel.setState({ nodes: [a, b], edges: [] })
    const out = await command('run_action', { action: 'Blend', inputs: { Overlay: a.id, Base: b.id }, params: { Mix: 0.8 } })
    await settle()
    expect(out).toMatchObject({ kind: 'custom', started: true })
    expect(nodeById(out.id)!.data).toMatchObject({ action: 'blend1', values: { cio_3_blend_factor: 0.8 }, bind: { cio_2_image: a.id, cio_1_image: b.id } })
    expect(upstream(out.id).map((n) => n.id).sort()).toEqual([a.id, b.id].sort())
    expect(queued).toHaveLength(1)
  })

  it('runs a tool action on one source as a derived node and says what a custom node still needs', async () => {
    const source = canvas(node('image', { outputs: [view('cat.png')] }))
    const tool = await command('run_action', { action: 'scale1', inputs: [source.id], params: { Scale: 2 } })
    expect(nodeById(tool.id)).toMatchObject({ type: 'image', data: { op: { type: 'action:scale1', values: { cio_2_scale_by: 2 } } } })
    const half = await command('run_action', { action: 'blend1', inputs: [source.id] })
    expect(half).toMatchObject({ kind: 'custom', started: false, missing: ['Overlay'] })
    await expect(command('run_action', { action: 'scale1', params: { Speed: 1 } })).rejects.toThrow('Speed')
    await expect(command('run_action', { action: 'nope' })).rejects.toThrow('list_actions')
  })

  it('adds, updates and applies custom actions through the canvas commands', async () => {
    const source = canvas(node('image', { outputs: [view('cat.png')] }))
    const { id } = await command('add_node', { kind: 'custom', action: 'scale1', params: { Scale: 0.25 }, inputs: [source.id] })
    expect(nodeById(id)!.data).toMatchObject({ name: 'Half size', action: 'scale1', values: { cio_2_scale_by: 0.25 } })
    await command('update_node', { id, params: { Scale: 4 } })
    expect(nodeById(id)!.data.values).toEqual({ cio_2_scale_by: 4 })
    const image = await command('add_node', { kind: 'image' })
    await command('update_node', { id: image.id, model: 'action:empty1', params: { Width: 64 } })
    expect(nodeById(image.id)!.data).toMatchObject({ model: 'action:empty1', values: { cio_1_width: 64 } })
    const applied = await command('apply_tool', { id: source.id, tool: 'action:scale1', params: { Scale: 3 } })
    expect(nodeById(applied.id)!.data.op).toEqual({ type: 'action:scale1', values: { cio_2_scale_by: 3 } })
  })

  it('inspects a workflow and saves, updates and deletes an action', async () => {
    const { rules } = await command('custom_action', { op: 'rules' })
    expect(rules).toContain('API-format')
    expect(rules).toContain('add_node kind custom')
    await expect(command('custom_action', { op: 'save', workflow: scaleGraph, name: 'Bad', io: { inputs: [{ node: '2', input: 'speed' }] } })).rejects.toThrow('node 2 has no widget speed')
    const seen = await command('custom_action', { op: 'inspect', workflow: scaleGraph })
    expect(seen.outputs).toEqual([{ node: '3', kind: 'image', title: 'Save Image' }])
    expect(seen.inputs.map((w: { input: string }) => w.input)).toEqual(expect.arrayContaining(['image', 'scale_by', 'upscale_method']))
    const made = await command('custom_action', {
      op: 'save', workflow: scaleGraph, name: 'Shrink', io: { inputs: [{ node: '1', input: 'image' }, { node: '2', input: 'scale_by', label: 'Factor' }], outputs: [{ node: '3' }] },
    })
    expect(made).toMatchObject({ saved: true, action: { name: 'Shrink', surface: 'tool', params: [{ label: 'Factor', type: 'FLOAT', default: 0.5 }] } })
    expect(saved.at(-1)!.io.inputs[0]).toMatchObject({ kind: 'image', required: true })
    const renamed = await command('custom_action', { op: 'save', action: made.action.id, description: 'Makes it smaller' })
    expect(renamed.action).toMatchObject({ id: made.action.id, description: 'Makes it smaller' })
    const broken = await command('custom_action', { op: 'save', workflow: scaleGraph, name: 'Nothing out', io: { inputs: [], outputs: [] } })
    expect(broken).toMatchObject({ saved: false })
    await command('custom_action', { op: 'delete', action: 'Shrink' })
    expect(useActions.getState().list.map((a) => a.name)).not.toContain('Shrink')
  })
})
