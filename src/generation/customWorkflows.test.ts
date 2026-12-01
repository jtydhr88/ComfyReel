import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PromptGraph } from '../platform/comfy/api'
import { checkWorkflow, fillWorkflow, parseApiWorkflow } from './customMarkers'
import { rulesText } from './routes'
import { customGraph, customWorkflowCommand, deleteCustomWorkflow, listCustomWorkflows, resizeTo, useWorkflowConfig } from './customWorkflows'
import { buildGraph } from './generate'
import { modelsFor } from './models'
import { canvas, media, node } from '../__tests__/graph'

const T2I = (): PromptGraph => ({
  1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'x.safetensors' } },
  2: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] }, _meta: { title: 'Positive @Prompt' } },
  3: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 }, _meta: { title: '@size' } },
  4: { class_type: 'KSampler', inputs: { seed: 1, model: ['1', 0], positive: ['2', 0], latent_image: ['3', 0] } },
  5: { class_type: 'VAEDecode', inputs: { samples: ['4', 0], vae: ['1', 2] } },
  6: { class_type: 'SaveImage', inputs: { images: ['5', 0], filename_prefix: 'x' } },
})

const files: Record<string, unknown> = {}

const setupFetch = globalThis.fetch

beforeEach(() => {
  for (const k of Object.keys(files)) delete files[k]
  useWorkflowConfig.setState({ config: {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = decodeURIComponent(String(url).split('?')[0])
    if (path.startsWith('/comfyreel/workflows/')) return setupFetch(url, init)
    const file = path.replace('/api/comfyreel/', '')
    if (file === 'prefs/workflow-config') {
      if (init?.method === 'PUT') files[file] = JSON.parse(init.body as string).value
      return Response.json({ value: files[file] ?? null })
    }
    if (init?.method === 'PUT') {
      files[file] = JSON.parse(init.body as string)
      return Response.json({ file })
    }
    if (init?.method === 'DELETE') {
      delete files[file]
      return Response.json({ ok: true })
    }
    if (file.split('/').length === 2) return Response.json({ files: Object.keys(files).filter((f) => f.startsWith(`${file}/`)).map((f) => f.slice(file.length + 1)).sort() })
    return file in files ? Response.json(files[file]) : Response.json({ error: 'not found' }, { status: 404 })
  }))
})

describe('custom workflow markers', () => {
  it('reads case-insensitive markers among other title words and fills them', () => {
    const graph = T2I()
    const { markers, errors } = checkWorkflow(graph, 'generate')
    expect(errors).toEqual([])
    expect(markers).toMatchObject({ prompt: '2', size: '3' })
    fillWorkflow(graph, markers, { prompt: 'a fox', width: 1024, height: 576, count: 2 })
    expect(graph[2].inputs.text).toBe('a fox')
    expect(graph[3].inputs).toMatchObject({ width: 1024, height: 576, batch_size: 2 })
    expect(graph[4].inputs.seed).not.toBe(1)
  })

  it('reports missing markers, wrong loaders and UI-format files', () => {
    const graph = T2I()
    delete graph[3]._meta
    expect(checkWorkflow(graph, 'generate').errors).toHaveLength(1)
    graph[2]._meta = { title: '@image @prompt' }
    expect(checkWorkflow(graph, 'edit').errors).toHaveLength(1)
    expect(() => parseApiWorkflow('{"nodes": [], "links": []}')).toThrow('customWorkflows.notApiFormat')
    expect(rulesText()).toContain('@prompt')
  })
})

describe('custom workflow assignment', () => {
  it('returns null while a feature is built in, and the filled graph once a file is installed', async () => {
    expect(await customGraph('generate', { prompt: 'x', width: 64, height: 64 })).toBeNull()
    expect(await customWorkflowCommand({ action: 'install', feature: 'generate', name: 'mine.api.json', workflow: T2I() })).toMatchObject({ installed: true, file: 'mine.json' })
    expect(files['custom-workflows/generate/mine.json']).toEqual(T2I())
    expect(files['prefs/workflow-config']).toEqual({ generate: 'mine.json' })
    const built = await customGraph('generate', { prompt: 'a fox', width: 64, height: 32 }, resizeTo(128, 64))
    expect(built?.result).toBe('6')
    expect(built?.graph[2].inputs.text).toBe('a fox')
    expect(built?.graph[6].inputs.images).toEqual(['cw_size', 0])
    const listed = await customWorkflowCommand({ action: 'list' }) as { features: { id: string; assigned: string | null; files: string[] }[] }
    expect(listed.features.find((f) => f.id === 'generate')).toMatchObject({ assigned: 'mine.json', files: ['mine.json'] })
    expect(await customWorkflowCommand({ action: 'assign', feature: 'generate', file: '' })).toEqual({ feature: 'generate', file: null })
    expect(await customGraph('generate', { prompt: 'x', width: 64, height: 64 })).toBeNull()
  })

  it('shows a generation workflow as an extra model next to the built-in ones', async () => {
    await customWorkflowCommand({ action: 'install', feature: 'generate', name: 'mine', workflow: T2I() })
    const models = modelsFor('image')
    expect(models.map((m) => m.id)).toEqual(expect.arrayContaining(['qwen-image-2.1', 'z-image-turbo', 'custom:generate']))
    expect(models.find((m) => m.id === 'custom:generate')).toMatchObject({ label: 'mine', custom: 'generate' })
    const listed = await customWorkflowCommand({ action: 'list' }) as { features: { id: string; use: string; model: string | null }[] }
    expect(listed.features.find((f) => f.id === 'generate')).toMatchObject({ use: 'model', model: 'custom:generate' })
    expect(listed.features.find((f) => f.id === 'cutout')).toMatchObject({ use: 'replaces', model: null })
    const builtIn = await buildGraph(canvas(node('image', { model: 'z-image-turbo', prompt: 'a fox' })))
    expect(Object.values(builtIn.graph).map((n) => n.class_type)).not.toContain('CheckpointLoaderSimple')
    const custom = await buildGraph(canvas(node('image', { model: 'custom:generate', prompt: 'a fox' })))
    expect(custom.graph[2].inputs.text).toBe('a fox')
    await expect(buildGraph(canvas(node('image', { model: 'custom:generate', prompt: 'x' }), [node('image', { outputs: [media('a.png')] }, 1)]))).rejects.toThrow('customWorkflows.takesNoImages')
    await customWorkflowCommand({ action: 'assign', feature: 'generate', file: '' })
    expect(modelsFor('image').map((m) => m.id)).not.toContain('custom:generate')
    await expect(buildGraph(canvas(node('image', { model: 'custom:generate', prompt: 'x' })))).rejects.toThrow('customWorkflows.gone')
  })

  it('writes mentions as plain numbered references for a custom reference to video workflow', async () => {
    const graph: PromptGraph = {
      1: { class_type: 'PrimitiveStringMultiline', inputs: { value: '' }, _meta: { title: '@prompt' } },
      2: { class_type: 'LoadImage', inputs: { image: '' }, _meta: { title: '@image' } },
      3: { class_type: 'LoadImage', inputs: { image: '' }, _meta: { title: '@image2' } },
      4: { class_type: 'ImageBatch', inputs: { image1: ['2', 0], image2: ['3', 0] } },
      5: { class_type: 'CreateVideo', inputs: { images: ['4', 0], fps: 24 } },
      6: { class_type: 'SaveVideo', inputs: { video: ['5', 0], filename_prefix: 'x' }, _meta: { title: '@save' } },
    }
    await customWorkflowCommand({ action: 'install', feature: 'refVideo', name: 'mine', workflow: graph })
    const target = node('video', { model: 'custom:refVideo', prompt: 'put @cat next to @dog' })
    target.data.settings = { ...target.data.settings, mode: 'reference' } as typeof target.data.settings
    const built = await buildGraph(canvas(target, [node('image', { name: 'cat', outputs: [media('cat.png')] }, 1), node('image', { name: 'dog', outputs: [media('dog.png')] }, 2)]))
    expect(built.graph[1].inputs.value).toBe('put image 1 next to image 2')
  })

  it('deletes a workflow and unassigns it', async () => {
    await customWorkflowCommand({ action: 'install', feature: 'generate', name: 'mine', workflow: T2I() })
    await deleteCustomWorkflow('generate', 'mine.json')
    expect(files).toEqual({ 'prefs/workflow-config': {} })
    expect(useWorkflowConfig.getState().config).toEqual({})
    expect(await listCustomWorkflows('generate')).toEqual([])
  })

  it('refuses a file an input cannot go into', async () => {
    await customWorkflowCommand({ action: 'install', feature: 'generate', name: 'mine', workflow: T2I() })
    useWorkflowConfig.setState({ config: { edit: 'mine.json' } })
    files['custom-workflows/edit/mine.json'] = files['custom-workflows/generate/mine.json']
    await expect(customGraph('edit', { image: 'a.png [input]', prompt: 'x' })).rejects.toThrow('mine.json')
  })
})

describe('custom workflow output', () => {
  it('refuses a graph without an output node and warns about unknown markers', () => {
    const graph = T2I()
    for (const [id, n] of Object.entries(graph)) if (/Save|Preview/.test(n.class_type)) delete graph[id]
    expect(checkWorkflow(graph, 'generate').errors).toContain('customWorkflows.noOutputNode')
    const marked = T2I()
    marked[2]._meta = { title: '@prompt @colour' }
    expect(checkWorkflow(marked, 'generate').warnings).toEqual(['customWorkflows.unknownMarker'])
  })
})
