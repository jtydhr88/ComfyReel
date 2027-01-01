import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { linkTo } from '../actionkit/link'
import type { ActionDef, PromptGraph } from '../actionkit/types'
import { customActionCommand } from '../agent/actionCommand'
import { asImported } from './describe'
import { EMPTY, INVERT, OBJECT_INFO } from './fixtures/defs'
import { loadActions } from './registry'
import { sourceName } from './sources'
import { useActions } from './store'
import { ActionsDialog } from './ui/ActionsDialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const PATH = 'workflows/cards/Solid.json'
const LINKED = linkTo(EMPTY, PATH, 'old')

const original = vi.mocked(fetch).getMockImplementation()
const host = document.createElement('div')
let root: ReturnType<typeof createRoot> | null = null
let stored: ActionDef[] = []
let graph: PromptGraph = {}
let saved: ActionDef[] = []

const moved = (title?: string): PromptGraph => {
  const { 1: image, 2: out } = EMPTY.workflow
  return { 7: title ? { ...image, _meta: { title } } : image, 9: { ...out, inputs: { ...out.inputs, images: ['7', 0] } } }
}

beforeEach(async () => {
  stored = [LINKED]
  graph = moved()
  saved = []
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin)
    if (init?.method === 'PUT') {
      saved.push(JSON.parse(init.body as string) as ActionDef)
      return Response.json({ id: saved.at(-1)!.id })
    }
    if (url.pathname === '/api/object_info') return Response.json(OBJECT_INFO)
    if (url.pathname === '/api/comfyreel/custom-actions') return Response.json({ actions: stored })
    if (url.pathname === '/api/comfyreel/sources/graph') return url.searchParams.get('path') === PATH ? Response.json(graph) : new Response('', { status: 404 })
    return Response.json({ sources: [{ path: PATH, hash: 'new' }], workflows: [] })
  })
  await loadActions()
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  useActions.setState({ open: false, list: [] })
  vi.mocked(fetch).mockImplementation(original!)
})

async function dialog() {
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    useActions.setState({ open: true })
    root!.render(createElement(ActionsDialog))
  })
  await vi.waitFor(() => expect(host.querySelector('.cr-source button')).not.toBeNull())
  return act(async () => host.querySelector<HTMLButtonElement>('.cr-source button')!.click())
}

describe('an action linked to its source workflow', () => {
  it('is named after the workflow without its folder root and extension', () => {
    expect([PATH, 'workflows/Form.app.json'].map(sourceName)).toEqual(['cards/Solid', 'Form'])
  })

  it('relinks at once when every binding is found', async () => {
    await dialog()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0].source).toEqual({ path: PATH, hash: 'new' })
    expect(saved[0].io.inputs.map((it) => [it.node, it.key])).toEqual([['7', 'cio_1_width'], ['7', 'cio_1_color']])
    await vi.waitFor(() => expect(host.querySelector('.cr-source button')).toBeNull())
  })

  it('opens the editor on a lost binding, and unlinks there', async () => {
    const twice = moved('Another')
    graph = { ...twice, 17: { ...twice[7], _meta: { title: 'Third' } }, 19: { ...twice[9], inputs: { ...twice[9].inputs, images: ['17', 0] } } }
    await dialog()
    await vi.waitFor(() => expect(host.querySelector('.cr-act-editor')).not.toBeNull())
    expect(saved).toEqual([])
    expect(host.querySelectorAll('.ak-exposed[data-missing] select')).toHaveLength(3)
    await act(async () => host.querySelector<HTMLButtonElement>('.cr-act-editor .cr-source button')!.click())
    expect(host.querySelector('.cr-source')).toBeNull()
  })

  it('comes without its link from an exported file', () => {
    expect(asImported(LINKED, [])).toMatchObject({ id: EMPTY.id, name: EMPTY.name })
    expect(asImported(LINKED, [])).not.toHaveProperty('source')
  })

  it('keeps its link when the agent renames it and loses it with a new workflow', async () => {
    await customActionCommand({ op: 'save', action: EMPTY.id, name: 'Card' })
    await customActionCommand({ op: 'save', action: EMPTY.id, workflow: moved() })
    await customActionCommand({ op: 'save', name: 'Invert', workflow: INVERT.workflow })
    expect(saved.map((def) => [def.name, def.source?.path])).toEqual([['Card', PATH], ['Card', undefined], ['Invert', undefined]])
  })
})
