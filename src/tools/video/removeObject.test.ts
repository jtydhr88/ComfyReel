import { describe, expect, it, vi } from 'vitest'

import { expectWired, media, named, node } from '../../__tests__/graph'
import { findTarget } from './findTarget'
import { opGraph } from '../ops'

vi.mock('./findTarget', () => ({ findTarget: vi.fn<typeof findTarget>(async () => [[0.1, 0.2, 0.3, 0.4], [0.6, 0.2, 0.2, 0.3]]) }))

const VIDEO = media('street.mp4', 1280, 720, 4)

describe('removeObject by text', () => {
  it('tracks the boxes found for the target and names it in the prompt', async () => {
    const built = await opGraph(
      { type: 'removeObject', target: 'the red car on the left!' },
      { prompt: '', images: [], videos: [VIDEO], audios: [], names: { image: [], video: [], audio: [] } },
      '',
      node('video'),
    )
    expectWired(built)
    expect(findTarget).toHaveBeenCalledWith(VIDEO, 'the red car on the left!')
    expect(named(built.graph, 'prompt').inputs.text).toBe('Remove the red car on the left.')
    expect(built.graph.s4.inputs.max_objects).toBe(2)
    expect(Object.keys(built.graph.sm.inputs)).toEqual(['masks.mask0', 'masks.mask1'])
  })
})

describe('removing marked subjects', () => {
  it('names the marks in the prompt, since the model does not see them', async () => {
    const inputs = { prompt: '', images: [], videos: [VIDEO], audios: [], names: { image: [], video: [], audio: [] } }
    const marks = [{ points: [[0.2, 0.2]] as [number, number][], text: '纸飞机' }, { points: [[0.6, 0.6]] as [number, number][], text: ' bird ' }]
    const withNames = await opGraph({ type: 'subjectEdit', marks, remove: true }, inputs, '', node('video'))
    expect(named(withNames.graph, 'prompt').inputs.text).toBe('Remove the 纸飞机 and the bird.')
    const bare = await opGraph({ type: 'subjectEdit', marks: [{ points: [[0.2, 0.2]], text: '' }], remove: true }, inputs, '', node('video'))
    expect(named(bare.graph, 'prompt').inputs.text).toBe('Remove the marked object.')
  })
})
