import { beforeEach, describe, expect, it, vi } from 'vitest'

const upload = vi.fn<(file: Blob, name: string) => Promise<string>>()
vi.mock('../platform/comfy/api', async (load) => ({ ...(await load<object>()), uploadFile: (file: Blob, name: string) => upload(file, name) }))

import { placeUploads, useUploads } from './paste'
import { useReel } from './store'

beforeEach(() => {
  useReel.setState({ nodes: [], edges: [] })
  useUploads.setState({}, true)
  upload.mockReset()
  URL.createObjectURL = () => 'blob:local'
  URL.revokeObjectURL = () => undefined
})

const file = (name: string) => new File(['x'], name, { type: 'image/png' })

describe('uploads on the canvas', () => {
  it('shows a node at once and fills it when the upload finishes', async () => {
    let done: (url: string) => void = () => undefined
    upload.mockReturnValue(new Promise((resolve) => { done = resolve }))
    const work = placeUploads([file('shot.png')], { x: 0, y: 0 })
    const [node] = useReel.getState().nodes
    expect(node.data.name).toBe('shot')
    expect(useUploads.getState()[node.id]).toEqual({ src: 'blob:local', kind: 'image' })
    done('/api/view?filename=shot.png')
    await work
    expect(useReel.getState().nodes[0].data.outputs).toEqual(['/api/view?filename=shot.png'])
    expect(useUploads.getState()).toEqual({})
  })

  it('removes the node when the upload fails', async () => {
    upload.mockRejectedValue(new Error('too large'))
    await placeUploads([file('big.png')], { x: 0, y: 0 })
    expect(useReel.getState().nodes).toEqual([])
  })
})
