import { afterEach, describe, expect, it, vi } from 'vitest'

const original = vi.mocked(fetch).getMockImplementation()

afterEach(() => {
  vi.mocked(fetch).mockImplementation(original!)
})

/** A page whose one run-on machine is a LAN instance that answers or not. */
function serve(up: () => boolean) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin)
    if (url.pathname === '/api/comfyreel/instances') return Response.json({ instances: [{ id: 'study', label: 'Study PC', host: 'x', port: 1, enabled: true }] })
    if (url.pathname === '/api/comfyreel/settings') return Response.json({ 'generation-target': 'study' })
    if (url.pathname === '/api/comfyreel/instances/status') return Response.json({ statuses: [{ id: 'study', online: up() }] })
    if (url.pathname.startsWith('/api/comfyreel/remote/object_info/study/')) {
      if (!up()) return new Response('cannot reach', { status: 502 })
      const name = decodeURIComponent(url.pathname.split('/').pop()!)
      return Response.json({ [name]: { input: { required: {}, optional: {} } } })
    }
    return original!(input, init)
  })
}

describe('model check', () => {
  it('shows a machine it cannot reach as unreachable, not as missing nodes, and checks again once the machine answers', async () => {
    vi.resetModules()
    let up = false
    serve(() => up)
    const { loadInstances } = await import('../platform/comfy/instances')
    const { loadModels, missingIn, recheckModels, unreachableNames, useModelCheck } = await import('./models')
    await loadInstances()
    await loadModels()
    expect(missingIn('i2v-minimax-h3.api.json')).toEqual([])
    expect(unreachableNames()).toEqual(['Study PC'])
    up = true
    recheckModels()
    await vi.waitFor(() => expect(useModelCheck.getState().unreachable).toEqual([]))
    expect(unreachableNames()).toEqual([])
  })

  it('reports the vectorize node pack while it is missing, and nothing while a custom workflow replaces it', async () => {
    vi.resetModules()
    serve(() => true)
    vi.mocked(fetch).mockImplementation(((inner) => async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin)
      if (url.pathname.endsWith('/UnlimitedSVGLoader')) return new Response('', { status: 404 })
      return inner!(input, init)
    })(vi.mocked(fetch).getMockImplementation()))
    const { loadInstances } = await import('../platform/comfy/instances')
    const { loadModels, missingIn, vectorizeMissing } = await import('./models')
    const { useWorkflowConfig } = await import('./customWorkflows')
    await loadInstances()
    await loadModels()
    expect(missingIn('vectorize-unlimited-svg.api.json')).toContain('UnlimitedSVGLoader')
    expect(vectorizeMissing()).toBe('models.notInstalled')
    useWorkflowConfig.setState({ config: { vectorize: 'mine.json' } })
    expect(vectorizeMissing()).toBeUndefined()
  })

  it('asks for the requirements while the trace node is missing', async () => {
    vi.resetModules()
    serve(() => true)
    const { loadInstances } = await import('../platform/comfy/instances')
    const { loadModels, traceMissing } = await import('./models')
    await loadInstances()
    await loadModels()
    expect(traceMissing()).toBeUndefined()
    vi.mocked(fetch).mockImplementation(((inner) => async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin)
      if (url.pathname.endsWith('/ComfyReelTraceSVG')) return new Response('', { status: 404 })
      return inner!(input, init)
    })(vi.mocked(fetch).getMockImplementation()))
    await loadModels()
    expect(traceMissing()).toBe('models.needsRequirements')
  })

  it('lists LoRAs of a machine it cannot reach as unreachable and lists them again once it answers', async () => {
    vi.resetModules()
    let up = false
    serve(() => up)
    vi.mocked(fetch).mockImplementation(((inner) => async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin)
      if (url.pathname === '/api/comfyreel/remote/loras/study') return up ? Response.json([{ name: 'a.safetensors', meta: null }]) : new Response('cannot reach', { status: 502 })
      return inner!(input, init)
    })(vi.mocked(fetch).getMockImplementation()))
    const { loadInstances } = await import('../platform/comfy/instances')
    const { loadLoras, reloadLoras, useLoras } = await import('./loras')
    await loadInstances()
    await loadLoras()
    expect(useLoras.getState()).toMatchObject({ all: [], unreachable: ['study'] })
    up = true
    await reloadLoras()
    expect(useLoras.getState()).toMatchObject({ all: [{ name: 'a.safetensors' }], unreachable: [] })
    up = false
    await reloadLoras()
    expect(useLoras.getState()).toMatchObject({ all: [{ name: 'a.safetensors' }], unreachable: ['study'] })
  })
})
