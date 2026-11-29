import { afterEach, describe, expect, it, vi } from 'vitest'

import { JobError } from '../platform/comfy/jobError'
import { useInstances } from '../platform/comfy/instances'
import { failure } from './failure'

vi.mock('../platform/i18n', () => ({ t: (key: string, ...args: unknown[]) => [key, ...args].join(' ') }))

const original = vi.mocked(fetch).getMockImplementation()

afterEach(() => {
  vi.mocked(fetch).mockImplementation(original!)
  useInstances.setState({ instances: [] })
})

/** This computer has the SAM Audio pack and a 4x upscaler; the LAN machine `gpu` has nothing. */
function serve() {
  useInstances.setState({ instances: [{ id: 'gpu', label: 'GPU box', host: 'h', port: 1, enabled: true }] })
  vi.mocked(fetch).mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    if (path === '/api/object_info/SAMAudioPipelineLoader') return Response.json({ SAMAudioPipelineLoader: { python_module: 'custom_nodes.ComfyUI-SAM-Audio', input: {} } })
    if (path === '/api/object_info/UpscaleModelLoader') return Response.json({ UpscaleModelLoader: { input: { required: { model_name: [['4x-UltraSharp.pth']] } } } })
    return Response.json({})
  })
}

describe('failure', () => {
  it('names the machine, the missing node and its pack, and offers a machine that has it', async () => {
    serve()
    const raw = "Node 'SAMAudioPipelineLoader' not found. The custom node may not be installed.: Node ID '#s1'"
    const out = await failure(new JobError(raw, 'gpu'))
    expect(out.error).toContain('GPU box')
    expect(out.error).toContain('SAMAudioPipelineLoader')
    expect(out.error).toContain('ComfyUI-SAM-Audio')
    expect(out.errorDetail).toBe(raw)
    expect(out.retryOn).toEqual(['local'])
  })

  it('names the missing model file and the folder it goes in', async () => {
    serve()
    const out = await failure(new JobError("UpscaleModelLoader: Value not in list (model_name: '4x-UltraSharp.pth')", 'gpu'))
    expect(out.error).toContain('4x-UltraSharp.pth')
    expect(out.error).toContain('upscale_models')
    expect(out.retryOn).toEqual(['local'])
  })

  it('puts any other machine failure behind a short line, and leaves our own messages alone', async () => {
    serve()
    expect(await failure(new JobError('list index out of range', 'gpu'))).toMatchObject({ errorDetail: 'list index out of range' })
    expect((await failure(new JobError('list index out of range', 'gpu'))).error).not.toContain('list index')
    expect(await failure(new Error('The task was interrupted'))).toEqual({ error: 'The task was interrupted', errorDetail: undefined, retryOn: undefined })
  })
})
