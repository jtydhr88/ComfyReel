import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { kindNode, nodeById, useReel } from '../canvas/store'
import addNode from './commands/add_node'
import updateNode from './commands/update_node'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('update_node settings', () => {
  it('merges video settings, maps the camera alias and keeps saved fields', () => {
    const video = canvas(node('video', { settings: { ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, duration: 5, style: 'old' } as never }))
    updateNode({ id: video.id, settings: { duration: 10, quality: 'fast', camera: 'pushIn' } })
    expect(kindNode(video.id, 'video')!.data.settings).toEqual({ ratio: '16:9', quality: 'fast', resolution: '1K', count: 1, duration: 10, style: 'old', cameras: ['pushIn'] })
  })

  it('rejects keys the node kind does not have and lists the valid ones', () => {
    const video = canvas(node('video'))
    expect(() => updateNode({ id: video.id, settings: { duration: 8, voice: 'af_heart' } }))
      .toThrow('unknown video settings voice; valid keys: ratio, quality, resolution, count, duration, mode, cameras, effect, attachment, camera')
    expect(kindNode(video.id, 'video')!.data.settings.duration).toBe(5)
    const image = canvas(node('image'))
    expect(() => updateNode({ id: image.id, settings: { duration: 8 } })).toThrow('unknown image settings duration; valid keys: ratio, quality, resolution, count, background, lens, seed, steps, size')
    const text = canvas(node('text'))
    expect(() => updateNode({ id: text.id, settings: { ratio: '1:1' } })).toThrow('unknown text settings ratio; valid keys: none')
  })

  it('normalizes the speech emotion', () => {
    const audio = canvas(node('audio', { model: 'cosyvoice' }))
    updateNode({ id: audio.id, settings: { emotion: 'happy', intensity: 0.5 } })
    expect(kindNode(audio.id, 'audio')!.data.settings).toMatchObject({ emotion: 'Happy', intensity: 0.5, duration: 30 })
  })
})

describe('add_node settings', () => {
  it('starts from the defaults of the new kind', () => {
    const { id } = addNode({ kind: 'video', x: 0, y: 0, settings: { duration: 8 } })
    expect(kindNode(id, 'video')!.data.settings).toEqual({ ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, duration: 8 })
    const edit = addNode({ kind: 'edit', x: 0, y: 0, settings: { resolution: '720p' } })
    expect(nodeById(edit.id)!.data).toMatchObject({ op: { type: 'concat' }, settings: { resolution: '720p', duration: 5 } })
    expect(() => addNode({ kind: 'image', x: 0, y: 0, settings: { mode: 'text' } })).toThrow('unknown image settings mode')
  })
})
