import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { normalizeIo } from '../actionkit/io'
import { linkTo } from '../actionkit/link'
import { createAction } from '../actionkit/rebind'
import type { ActionDef, PromptGraph } from '../actionkit/types'
import { EMPTY } from '../actions/fixtures/defs'
import type { WorkflowLink } from '../actions/sources'
import { FeatureLinks } from './FeatureLinks'
import type { ComfyApi, ComfyApp, EditorWorkflow, LiveNode, WorkflowStore } from './host'
import { createLinks, staleCount, type Links } from './links'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const PATH = 'workflows/Solid.json'
const CUTOUT: PromptGraph = {
  1: { class_type: 'LoadImage', inputs: { image: undefined }, _meta: { title: '@image' } },
  2: { class_type: 'SaveImage', inputs: { images: ['1', 0] } },
}
const PAIR: PromptGraph = {
  1: { class_type: 'LoadImage', inputs: { image: 'a.png' }, _meta: { title: 'Photo @image' } },
  2: { class_type: 'LoadImage', inputs: { image: 'b.png' }, _meta: { title: 'Photo' } },
  3: { class_type: 'ImageBlend', inputs: { image1: ['1', 0], image2: ['2', 0] }, _meta: { title: 'Blend' } },
  4: { class_type: 'SaveImage', inputs: { images: ['3', 0] }, _meta: { title: 'Save' } },
}

type Watch = Parameters<WorkflowStore['$onAction']>[0]

let calls: [string, string, unknown][] = []
let workflows: WorkflowLink[] = []
let actions: ActionDef[] = []
let hashOf: (body: string) => string
let graph: PromptGraph = CUTOUT
let active: EditorWorkflow
let watchers: Watch[] = []
let events: (() => void)[] = []
let links: Links
const execute = vi.fn<(id: string) => Promise<void>>(async () => {})

const live = (id: string) => ({
  type: graph[id].class_type,
  get title() { return graph[id]._meta?.title ?? '' },
  set title(title: string) { graph = { ...graph, [id]: { ...graph[id], _meta: { title } } } },
}) as unknown as LiveNode
let nodes: Record<string, LiveNode> = {}

const store = { get activeWorkflow() { return active }, $onAction: (watch: Watch) => { watchers.push(watch) } }

const api: ComfyApi = {
  async fetchApi(route, init) {
    const [path] = route.split('?')
    if (init?.method !== 'GET') calls.push([init!.method!, decodeURIComponent(route), JSON.parse(init!.body as string)])
    if (path === '/comfyreel/sources') return Response.json(init?.method === 'PUT' ? { hash: hashOf(init.body as string) } : { sources: [{ path: PATH, hash: 'new' }], workflows })
    if (path === '/comfyreel/custom-actions') return Response.json({ actions })
    if (path === '/comfyreel/custom-workflows/cutout') return Response.json({ files: ['Taken.json'] })
    if (path === '/comfyreel/prefs/tool-workflows') return Response.json({ value: { upscale: 'Big.json' } })
    return Response.json({})
  },
  addEventListener: (_, handler) => { events.push(handler) },
}

async function perform(name: string, workflow: EditorWorkflow, work: () => unknown = () => undefined) {
  const done: ((result: unknown) => void)[] = []
  for (const watch of watchers) watch({ name, args: [workflow], after: (fn) => { done.push(fn) } })
  const result = work()
  for (const fn of done) fn(result)
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(async () => {
  calls = []
  workflows = []
  actions = [linkTo(EMPTY, PATH, 'old')]
  hashOf = () => 'new'
  watchers = []
  events = []
  graph = CUTOUT
  active = { path: PATH, filename: 'Solid', isPersisted: true }
  nodes = { 1: live('1'), 2: live('2') }
  execute.mockClear()
  const app = {
    graphToPrompt: async () => ({ output: graph }),
    rootGraph: { getNodeById: (id: string) => nodes[id] ?? null },
    extensionManager: { command: { execute } },
  } as unknown as ComfyApp
  links = createLinks(app, api)
  links.watch(store)
  await links.load()
})

describe('the workflow store watcher', () => {
  it('sends the graph of a linked workflow when it is saved', async () => {
    await perform('saveWorkflow', active)
    expect(calls).toEqual([['PUT', `/comfyreel/sources?path=${PATH}`, { ...CUTOUT, 1: { ...CUTOUT[1], inputs: { image: null } } }]])
  })

  it('leaves a workflow alone that is not linked or not the open one', async () => {
    await perform('saveWorkflow', { path: 'workflows/Other.json', filename: 'Other', isPersisted: true })
    active = { path: 'workflows/Other.json', filename: 'Other', isPersisted: true }
    await perform('saveWorkflow', active)
    expect(calls).toEqual([])
  })

  it('moves the link on a rename and sends the save that follows to the new path', async () => {
    await Promise.all([
      perform('renameWorkflow', active, () => { active.path = 'workflows/New.json' }),
      perform('saveWorkflow', active),
    ])
    expect(calls.map(([method, route]) => [method, route])).toEqual([['POST', '/comfyreel/sources/move'], ['PUT', '/comfyreel/sources?path=workflows/New.json']])
    expect(calls[0][2]).toEqual({ from: PATH, to: 'workflows/New.json' })
  })

  it('keeps the link where it is when a rename is refused', async () => {
    await perform('renameWorkflow', active, () => false)
    expect(calls).toEqual([])
  })

  it('follows the open workflow and counts its stale items', async () => {
    expect(links.use.getState().workflow).toEqual({ path: PATH, name: 'Solid' })
    expect(staleCount(links.use.getState())).toBe(1)
    workflows = [{ action: 'cutout', file: 'a.json', path: PATH, hash: 'old' }, { action: 'cutout', file: 'b.json', path: PATH, hash: 'new' }]
    for (const event of events) event()
    await vi.waitFor(() => expect(staleCount(links.use.getState())).toBe(2))
    active = { path: 'workflows/Unsaved.json', filename: 'Unsaved', isPersisted: false }
    await perform('openWorkflow', active)
    expect(links.use.getState().workflow).toBeNull()
    expect(staleCount(links.use.getState())).toBe(0)
  })
})

describe('a title change of the form', () => {
  const io = normalizeIo({ inputs: [{ node: '1', input: 'image', kind: 'image', label: 'Picture' }], outputs: [{ node: '4', kind: 'image', label: 'Image' }] })
  const linked = (id: string, hash: string) => createAction({ id, name: id, workflow: PAIR, io, source: { path: PATH, hash } })

  beforeEach(async () => {
    graph = PAIR
    nodes = { 1: live('1'), 2: live('2') }
    hashOf = (body) => (body === JSON.stringify(PAIR) ? 'before' : 'after')
    actions = [linked('fresh', 'before'), linked('stale', 'old')]
    workflows = [
      { action: 'cutout', file: 'own.json', path: PATH, hash: 'before' },
      { action: 'cutout', file: 'fresh.json', path: PATH, hash: 'before' },
      { action: 'cutout', file: 'stale.json', path: PATH, hash: 'old' },
      { action: 'generate', file: 'lost.json', path: PATH, hash: 'before' },
      { action: 'cutout', file: 'other.json', path: 'workflows/Other.json', hash: 'before' },
    ]
    await links.load()
  })

  it('brings the links that were up to date along, and only those', async () => {
    await links.retitle(PATH, { 1: 'Photo', 2: 'Photo @image' }, {}, workflows[0])
    const saved = calls.filter(([, route]) => !route.startsWith('/comfyreel/sources'))
    expect(saved.map(([, route]) => route)).toEqual(['/comfyreel/custom-actions/fresh', `/comfyreel/custom-workflows/cutout/fresh.json?path=${PATH}&hash=after`])
    expect(saved[0][2]).toMatchObject({ source: { path: PATH, hash: 'after' }, workflow: graph, io: { inputs: [{ node: '1' }] }, nodes: { 1: { title: 'Photo' } } })
    expect(saved[1][2]).toEqual(graph)
  })

  it('brings nothing along when no title changes or the graph had other changes', async () => {
    await links.retitle(PATH, {}, {})
    expect(calls).toEqual([])
    graph = { ...PAIR, 1: { ...PAIR[1], inputs: { image: 'c.png' } } }
    await links.retitle(PATH, { 1: 'Photo', 2: 'Photo @image' }, {})
    expect(calls.map(([, route]) => route)).toEqual([`/comfyreel/sources?path=${PATH}`, `/comfyreel/sources?path=${PATH}`])
  })
})

describe('linking to a built-in feature', () => {
  const PHOTO: PromptGraph = { ...CUTOUT, 1: { ...CUTOUT[1], _meta: { title: 'Photo' } } }

  async function panel(name = 'Solid') {
    const host = document.createElement('div')
    document.body.append(host)
    await act(async () => createRoot(host).render(<FeatureLinks links={links} workflow={{ path: PATH, name }} objectInfo={{}} />))
    return host
  }

  async function form(name: string) {
    const host = await panel(name)
    await act(async () => host.querySelector<HTMLButtonElement>('.ak-link-create')!.click())
    await pick(host.querySelector('select')!, 'cutout')
    return host
  }

  const saveOf = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-action="save"]')!
  const nodeOf = (host: HTMLElement, marker: string) => host.querySelector<HTMLSelectElement>(`[data-marker="${marker}"] select`)!
  const click = (button: HTMLElement) => act(async () => button.click())

  const pick = (select: HTMLSelectElement, value: string) => act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })

  it('saves the workflow with its source and picks it for the tool', async () => {
    const host = await form('Solid')
    expect(nodeOf(host, 'image').value).toBe('1')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('select')).toBeNull())
    expect(execute).not.toHaveBeenCalled()
    expect(calls.slice(1).map(([method, route]) => [method, route])).toEqual([
      ['PUT', '/comfyreel/prefs/tool-workflows'], ['PUT', `/comfyreel/custom-workflows/cutout/Solid.json?path=${PATH}&hash=new`],
    ])
    expect(calls[1][2]).toEqual({ value: { upscale: 'Big.json', cutout: 'Solid.json' } })
  })

  it('titles the chosen node and saves the workflow before it links', async () => {
    graph = PHOTO
    const host = await form('Solid')
    await pick(nodeOf(host, 'image'), '')
    expect(saveOf(host).disabled).toBe(true)
    await pick(nodeOf(host, 'image'), '1')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('select')).toBeNull())
    expect(execute).toHaveBeenCalledWith('Comfy.SaveWorkflow')
    expect(graph[1]._meta?.title).toBe('Photo @image')
    expect(calls.at(-1)![2]).toMatchObject({ 1: { _meta: { title: 'Photo @image' } } })
  })

  it('asks for the nodes when a relinked workflow lost a marker', async () => {
    graph = PHOTO
    workflows = [{ action: 'cutout', file: 'Solid.json', path: PATH, hash: 'old' }]
    await links.load()
    const host = await panel()
    await click(host.querySelector('[data-action="relink"]')!)
    expect(calls).toEqual([])
    expect(host.querySelector('input')).toBeNull()
    await pick(nodeOf(host, 'image'), '1')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('select')).toBeNull())
    expect(calls.slice(-2).map(([, route]) => route)).toEqual([`/comfyreel/sources?path=${PATH}`, `/comfyreel/custom-workflows/cutout/Solid.json?path=${PATH}&hash=new`])
  })

  it('edits the markers of a linked workflow and relinks it', async () => {
    graph = {
      1: CUTOUT[1], 2: { ...CUTOUT[2], inputs: { ...CUTOUT[2].inputs, n: ['3', 0] } },
      3: { class_type: 'PrimitiveInt', inputs: { value: 3 }, _meta: { title: 'Int' } },
    }
    nodes[3] = live('3')
    workflows = [{ action: 'layers', file: 'Solid.json', path: PATH, hash: 'new' }]
    await links.load()
    const host = await panel()
    await click(host.querySelector('[data-action="edit"]')!)
    expect(host.querySelector('input')).toBeNull()
    expect(nodeOf(host, 'image').value).toBe('1')
    await pick(nodeOf(host, 'layers'), '3')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('select')).toBeNull())
    expect(graph[3]._meta?.title).toBe('Int @layers')
    expect(execute).toHaveBeenCalledWith('Comfy.SaveWorkflow')
    expect(calls.at(-1)![1]).toBe(`/comfyreel/custom-workflows/layers/Solid.json?path=${PATH}&hash=new`)
  })

  it('shows the other problems of the check as text', async () => {
    graph = { 1: CUTOUT[1], 2: { class_type: 'MaskToImage', inputs: { mask: ['1', 1] } } }
    const host = await form('Solid')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('.ak-link-error')?.textContent).toBe('customWorkflows.noOutputNode'))
    expect(calls.map(([, route]) => route)).toEqual([`/comfyreel/sources?path=${PATH}`])
  })

  it('asks for another name when the feature has one like it, before any title changes', async () => {
    graph = PHOTO
    const host = await form('Taken')
    await pick(nodeOf(host, 'image'), '1')
    await click(saveOf(host))
    await vi.waitFor(() => expect(host.querySelector('.ak-link-error')?.textContent).toBe('links.taken'))
    expect(graph).toBe(PHOTO)
    expect(calls).toEqual([])
  })
})
