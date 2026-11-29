import { beforeEach, describe, expect, it, vi } from 'vitest'

import { expectWired, media } from '../__tests__/graph'
import type { PromptGraph } from '../platform/comfy/api'
import { cleanViewPrefs, completeViews, DEFAULT_VIEWS, loadViewPrefs, saveViewPrefs, useViewPrefs, VIEW_PROMPTS, viewPrompts } from './subjectViews'

const queued: PromptGraph[] = []
vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: async (graph: PromptGraph) => {
    queued.push(graph)
    return 'prompt'
  },
  waitForFiles: async () => [],
}))

let stored: unknown = null
const writes: unknown[] = []
const setupFetch = globalThis.fetch

beforeEach(() => {
  queued.length = 0
  writes.length = 0
  stored = null
  useViewPrefs.setState({ views: DEFAULT_VIEWS, prompts: {}, loaded: false })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).includes('/prefs/subject-views')) return setupFetch(url, init)
    if (init?.method === 'PUT') {
      stored = JSON.parse(init.body as string).value
      writes.push(stored)
    }
    return Response.json({ value: stored })
  }))
})

const encodes = (g: PromptGraph) => Object.values(g).filter((n) => n.class_type === 'TextEncodeQwenImage21')

describe('subject views', () => {
  it('keeps the three side and back views by default', async () => {
    await completeViews(media('a.png'))
    const g = queued[0]
    expectWired({ graph: g, result: '9' })
    expect(encodes(g).map((n) => n.inputs.prompt)).toEqual([VIEW_PROMPTS.left, VIEW_PROMPTS.right, VIEW_PROMPTS.back])
    expect(encodes(g).every((n) => n.inputs.resolution === 1024)).toBe(true)
    expect(g[9].inputs.filename_prefix).toBe('comfyreel/views')
  })

  it('runs the remembered views with their edited prompts', async () => {
    stored = { views: ['front', 'left'], prompts: { front: 'Show the front.' } }
    await completeViews(media('a.png'))
    expect(encodes(queued[0]).map((n) => n.inputs.prompt)).toEqual([VIEW_PROMPTS.left, 'Show the front.'])
  })

  it('runs a single view without copies', async () => {
    await completeViews(media('a.png'), ['Show the back.'])
    expect(encodes(queued[0])).toHaveLength(1)
    expect(Object.values(queued[0]).map((n) => n.class_type)).not.toContain('ImageBatch')
  })

  it('cleans what it reads and stores only edited prompts', async () => {
    expect(cleanViewPrefs({ views: ['back', 'nope', 'left'], prompts: { left: VIEW_PROMPTS.left, back: ' ', front: 'x', bad: 'y' } }))
      .toEqual({ views: ['left', 'back'], prompts: { front: 'x' } })
    expect(cleanViewPrefs({ views: [] })).toEqual({ views: DEFAULT_VIEWS, prompts: {} })
    expect(cleanViewPrefs('junk')).toEqual({ views: DEFAULT_VIEWS, prompts: {} })
    await saveViewPrefs({ views: ['right'], prompts: { right: 'Turn right.', back: VIEW_PROMPTS.back } })
    expect(writes).toEqual([{ views: ['right'], prompts: { right: 'Turn right.' } }])
    expect(await loadViewPrefs()).toMatchObject({ views: ['right'] })
  })

  it('falls back to the default text for a blank prompt', () => {
    expect(viewPrompts({ views: ['back'], prompts: { back: '  ' } })).toEqual([VIEW_PROMPTS.back])
  })
})
