import { describe, expect, it } from 'vitest'

import { expectWired, media } from '../__tests__/graph'
import { stitchGraph } from './longVideo'

describe('stitchGraph', () => {
  it('concatenates a single clip directly', async () => {
    const built = await stitchGraph([media('a.mp4')])
    expectWired(built)
    expect(built.graph.c.inputs['videos.video0']).toEqual(['l0', 0])
    expect(built.graph.s.inputs.video).toEqual(['c', 0])
  })

  it('feeds uniform clips straight into ConcatenateVideo in order', async () => {
    const built = await stitchGraph([media('a.mp4'), media('b.mp4'), media('c.mp4')])
    expectWired(built)
    const { inputs } = built.graph.c
    expect(built.graph.c.class_type).toBe('ConcatenateVideo')
    expect(Object.keys(inputs).filter((k) => k.startsWith('videos.'))).toEqual(['videos.video0', 'videos.video1', 'videos.video2'])
    expect(inputs['videos.video2']).toEqual(['l2', 0])
    expect(Object.values(built.graph).some((n) => n.class_type === 'ImageScale')).toBe(false)
  })

  it('rescales every clip to the first clip size when sizes differ', async () => {
    const built = await stitchGraph([media('a.mp4', 1280, 720), media('b.mp4', 720, 1280)])
    expectWired(built)
    expect(built.graph.r0.inputs).toMatchObject({ width: 1280, height: 720, crop: 'center' })
    expect(built.graph.r1.inputs).toMatchObject({ width: 1280, height: 720 })
    expect(built.graph.c.inputs['videos.video1']).toEqual(['v1', 0])
    expect(built.graph.v1.inputs).toMatchObject({ images: ['r1', 0], audio: ['g1', 1], fps: ['g1', 2] })
  })

  it('annotates the loaded files', async () => {
    const built = await stitchGraph([media('a.mp4'), media('b.mp4')])
    expect(built.graph.l1.inputs.file).toBe('comfyreel/b.mp4 [output]')
  })
})
