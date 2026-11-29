import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAction } from '../actionkit/rebind'
import { normalizeIo } from '../actionkit/io'
import { BLEND, OBJECT_INFO, OPTIONAL, SCALE } from './fixtures/defs'
import { reloadObjectInfo } from './objectInfo'
import { actionBuilt, assign, fill, missingOf, type Sources } from './run'

const original = vi.mocked(fetch).getMockImplementation()

beforeEach(() => {
  vi.mocked(fetch).mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    return path === '/api/object_info' ? Response.json(OBJECT_INFO) : new Response('', { status: 404 })
  })
  void reloadObjectInfo().catch(() => {})
})
afterEach(() => vi.mocked(fetch).mockImplementation(original!))

const src = (part: Partial<Sources>): Sources => ({ media: {}, bound: {}, texts: [], prompt: '', ...part })

const view = (name: string) => `/api/view?filename=${name}&subfolder=comfyreel&type=output`

const TEXTS = createAction({
  id: 't1', name: 'Texts', workflow: { 1: { class_type: 'Note', inputs: { text: 'default prompt', title: '', caption: '' } } },
  io: normalizeIo({
    inputs: [
      { node: '1', input: 'title', kind: 'text', label: 'Title' },
      { node: '1', input: 'text', kind: 'text', label: 'Prompt', prompt: true },
      { node: '1', input: 'caption', kind: 'text', label: 'Caption', required: true },
    ],
    outputs: [],
  }),
})

describe('mapping sources to action inputs', () => {
  it('fills media inputs of each kind in slot order', () => {
    expect(assign(BLEND, { media: { image: ['a', 'b', 'c'] }, bound: {}, texts: [] })).toEqual({ cio_1_image: 'a', cio_2_image: 'b' })
  })

  it('lets a bound source take its input and the rest follow in order', () => {
    expect(assign(BLEND, { media: { image: ['a'] }, bound: { cio_1_image: 'z' }, texts: [] })).toEqual({ cio_1_image: 'z', cio_2_image: 'a' })
  })

  it('gives the first linked text to the main prompt, then to the other text inputs in order', () => {
    const values = fill(TEXTS, { cio_1_title: 'typed' }, src({ texts: ['linked one', 'linked two'], prompt: 'own words' }))
    expect(values).toEqual({ cio_1_title: 'linked two', cio_1_text: 'linked one\nown words' })
  })

  it('keeps form values for inputs nothing linked fills', () => {
    expect(fill(TEXTS, { cio_1_title: 'typed', cio_1_caption: 'cap' }, src({}))).toEqual({ cio_1_title: 'typed', cio_1_caption: 'cap' })
  })

  it('reports required inputs that are still empty', () => {
    expect(missingOf(BLEND, { cio_1_image: 'a' }).map((it) => it.label)).toEqual(['Overlay'])
    expect(missingOf(TEXTS, {}).map((it) => it.label)).toEqual(['Caption'])
    expect(missingOf(SCALE, { cio_1_image: 'a' })).toEqual([])
  })
})

describe('building the prompt to queue', () => {
  it('writes file references and params into the workflow and names the output nodes', async () => {
    const built = await actionBuilt(SCALE, { cio_2_scale_by: 2 }, src({ media: { image: [view('cat.png')] } }))
    expect(built.result).toBe('3')
    expect(built.outputs).toEqual([{ node: '3', kind: 'image' }])
    expect(built.graph['1'].inputs.image).toBe('comfyreel/cat.png [output]')
    expect(built.graph['2'].inputs.scale_by).toBe(2)
  })

  it('keeps the workflow whole when dropping an empty optional input would cut off its output', async () => {
    const built = await actionBuilt(OPTIONAL, {}, src({ media: { image: [view('a.png')] } }))
    expect(Object.keys(built.graph).sort()).toEqual(['1', '2', '3', '4'])
    expect(built.graph['1'].inputs.image).toBe('comfyreel/a.png [output]')
    expect(built.graph['2'].inputs.image).toBe('example.png')
  })

  it('refuses to queue while a required input is missing', async () => {
    await expect(actionBuilt(BLEND, {}, src({ media: { image: [view('a.png')] } }))).rejects.toThrow('actions.missing')
  })
})
