import { describe, expect, it } from 'vitest'

import { canvas, expectWired, media, node } from '../../__tests__/graph'
import { buildGraph } from '../../generation/generate'
import { aboutSound } from './videoEdit'

const CLIP = `${media('clip.mp4', 1344, 768, 6)}&audio`
const source = () => node('video', { outputs: [CLIP] }, 0)
const timeline = (g: Record<string, { inputs: Record<string, unknown> }>) => JSON.parse(String(g.jt.inputs.timeline))

describe('guided reshoot and extend', () => {
  it('reshoots a segment seeing it, anchored by five source frames at each end, and keeps the source sound', async () => {
    const built = await buildGraph(canvas(node('video', { prompt: 'she waves', op: { type: 'reshoot', segments: [{ start: 1, end: 4 }] } }, 100), [source()]))
    expectWired(built)
    const g = built.graph
    expect(g['r0:gc'].class_type).toBe('MiniMaxH3ReferenceToVideo')
    expect(g['r0:gc'].inputs['ref_videos.ref_video_0']).toEqual(['r0:gss', 0])
    expect(g['r0:gsw'].inputs).toMatchObject({ start_time: 1, duration: 3 })
    expect(g['r0:gsr'].inputs.rate).toBe(24)
    expect(g['r0:gsn'].inputs.length).toBe(72)
    expect(g['r0:gg2'].inputs.frame_idx).toBe(67)
    expect(g['r0:gf2'].inputs).toMatchObject({ batch_index: 67, length: 5 })
    const spec = timeline(g)
    const g5 = 5 / 24
    const spans = [[0, 1 + g5], [g5, 3 - 2 * g5], [4 - g5, 2 + g5]].map(([a, b]) => [expect.closeTo(a), expect.closeTo(b)])
    expect(spec.video.map((v: { offset: number; duration: number }) => [v.offset, v.duration])).toEqual(spans)
    expect(spec.video.every((v: { muted?: boolean }) => v.muted)).toBe(true)
    expect(spec.audio).toEqual([{ src: 'comfyreel/clip.mp4 [output]', start: 0, offset: 0, duration: 6 }])
  })

  it('reshoots freely between the anchors and keeps the new sound when the text is about the sound', async () => {
    const built = await buildGraph(canvas(node('video', { prompt: 'she sings a song', op: { type: 'reshoot', segments: [{ start: 0, end: 6 }], free: true } }, 100), [source()]))
    expect(built.graph['r0:gc'].class_type).toBe('MiniMaxH3ImageToVideo')
    expect(timeline(built.graph).audio).toEqual([])
  })

  it('extends from the last 22 frames before the cut, with their sound, and joins after them', async () => {
    const built = await buildGraph(canvas(node('video', { op: { type: 'extend', seconds: 5, join: true, until: 4 } }, 100), [source()]))
    expectWired(built)
    const g = built.graph
    expect(g.gsw.inputs).toMatchObject({ start_time: 74 / 24, duration: 22 / 24 })
    expect(g.gg1.inputs).toMatchObject({ frame_idx: 0, image: ['gss', 0], audio: ['gsc', 1] })
    expect(g.gd3.inputs).toMatchObject({ batch_index: 22, length: 120 })
    expect(timeline(g).video.map((v: { offset: number; duration: number }) => [v.offset, v.duration])).toEqual([[0, 4], [0, 5]])
  })

  it('tells instructions about the sound', () => {
    expect([aboutSound('她转头看窗外'), aboutSound('让她唱歌'), aboutSound('he says hello')]).toEqual([false, true, true])
  })
})
