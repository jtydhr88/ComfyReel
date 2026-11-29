import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActionDef } from '../actionkit/types'
import { modelOf, modelsFor } from '../generation/models'
import { opGraph, opMissing, opOutput, readsPrompt, type Op } from '../tools/ops'
import { EMPTY, INVERT, SCALE } from './fixtures/defs'
import { deleteAction, loadActions, saveAction } from './registry'
import { useActions } from './store'

const original = vi.mocked(fetch).getMockImplementation()
const requests: { method: string; path: string; body?: ActionDef }[] = []
let stored: ActionDef[] = []

beforeEach(() => {
  requests.length = 0
  stored = [SCALE, EMPTY]
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as ActionDef : undefined
    requests.push({ method, path, body })
    if (path === '/api/comfyreel/custom-actions') return Response.json({ actions: stored })
    return Response.json(method === 'PUT' ? { id: body!.id } : { ok: true })
  })
})
afterEach(() => vi.mocked(fetch).mockImplementation(original!))

const op = (id: string): Op => ({ type: `action:${id}`, values: {} })
const inputs = (images: string[] = []) => ({ prompt: '', images, videos: [], audios: [], names: { image: [], video: [], audio: [] } })

describe('the action registry', () => {
  it('loads the user actions and registers each as a tool op', async () => {
    await loadActions()
    expect(useActions.getState().list.map((a) => a.id)).toEqual(['scale1', 'empty1'])
    expect(opOutput(op('scale1'))).toBe('image')
    expect(readsPrompt(op('scale1'))).toBe(false)
    expect(opMissing(op('scale1'), inputs(), false)).toBe('media')
    expect(opMissing(op('scale1'), inputs(['/api/view?filename=a.png']), false)).toBeNull()
  })

  it('offers an action without required media as a model of the kind it makes', async () => {
    await loadActions()
    expect(modelsFor('image').map((m) => m.id)).toContain('action:empty1')
    expect(modelsFor('image').map((m) => m.id)).not.toContain('action:scale1')
    expect(modelsFor('video').map((m) => m.id)).not.toContain('action:empty1')
    expect(modelOf('action:empty1')).toMatchObject({ label: 'Solid colour', kind: 'image', action: 'empty1' })
  })

  it('saves a new action, replaces an edited one in place and forgets a deleted one', async () => {
    await loadActions()
    await saveAction(INVERT)
    await saveAction({ ...SCALE, name: 'Quarter size' })
    expect(useActions.getState().list.map((a) => a.name)).toEqual(['Quarter size', 'Solid colour', 'Invert'])
    expect(requests.filter((r) => r.method === 'PUT').map((r) => [r.path, r.body?.name])).toEqual([
      ['/api/comfyreel/custom-actions/invert1', 'Invert'],
      ['/api/comfyreel/custom-actions/scale1', 'Quarter size'],
    ])
    await deleteAction('scale1')
    expect(requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/comfyreel/custom-actions/scale1' })
    expect(useActions.getState().list.map((a) => a.id)).toEqual(['empty1', 'invert1'])
    await expect(opGraph(op('scale1'), inputs(['/api/view?filename=a.png']), '', {} as never)).rejects.toThrow('actions.gone')
  })
})
