import { describe, expect, it } from 'vitest'

import { canvas, expectWired, media, node } from '../__tests__/graph'
import { buildGraph } from './generate'
import { defaultSettings } from './settings'
import { planSystem, stitchGraph, takesOf, type Segment } from './longVideo'
import { alignFrames, joinGraph, OVERLAP, takeGraph } from './continuation'
import { songCuts, takeStep, type TakePlan } from './longTake'

const take = (file: string, duration: number, tail?: number) =>
  node('video', { outputs: [media(file)], settings: { ...defaultSettings('video'), duration, ...(tail === undefined ? {} : { tail }) } })

const timeline = (built: { graph: Record<string, { inputs: Record<string, unknown> }> }) => JSON.parse(String(built.graph.j.inputs.timeline))

describe('stitchGraph', () => {
  it('joins the takes on the local timeline renderer with exact lengths', async () => {
    const built = await stitchGraph([take('a.mp4', 15), take('b.mp4', 15, 360 - OVERLAP), take('c.mp4', 10)])
    expectWired(built)
    expect(built.runOn).toBe('local')
    const spec = timeline(built)
    expect(spec.duration).toBe(40)
    expect(spec.video.map((v: { offset: number }) => v.offset)).toEqual([0, OVERLAP / 24, 0])
    expect(spec.video.map((v: { start: number }) => v.start)).toEqual([0, 15, 30])
    expect(spec.video[1].src).toBe('comfyreel/b.mp4 [output]')
    expect(spec.audio).toEqual([])
  })
})

describe('continuation takes', () => {
  it('aligns lengths to the H3 grid', () => {
    expect(alignFrames(120)).toBe(124)
    expect(alignFrames(22 + 336)).toBe(362)
    expect(alignFrames(1)).toBe(5)
  })

  it('anchors the tail of the previous take and a window of the soundtrack', async () => {
    const built = await takeGraph({
      prompt: 'sing', width: 544, height: 736, frames: 362, turbo: true, refs: [media('face.png')],
      tail: { video: media('prev.mp4'), from: 221, sound: false }, audio: { src: media('song.wav'), start: 9.2 },
    })
    expectWired(built)
    const g = built.graph
    expect(g.tv.inputs.file).toBe('comfyreel/prev.mp4 [output]')
    expect(g.tvw.inputs).toMatchObject({ start_time: 221 / 24, duration: OVERLAP / 24 })
    expect(g.tvr).toMatchObject({ class_type: 'ComfyReelFrameRate', inputs: { fps: ['tvc', 2], rate: 24 } })
    expect(g.tvn.inputs).toMatchObject({ image: ['tvr', 0], batch_index: 0, length: OVERLAP })
    expect(g.tg.inputs.image).toEqual(['tvn', 0])
    expect(g.tg.inputs.audio).toBeUndefined()
    expect(g.sb.inputs).toMatchObject({ start_index: 9.2, duration: 362 / 24 })
    expect(Object.values(g).find((n) => n.class_type === 'BasicGuider')!.inputs.conditioning).toEqual(['sg', 0])
    expect(Object.values(g).some((n) => n.class_type === 'MiniMaxH3ReferenceToVideo')).toBe(true)
  })

  it('opens on a first frame with the first/last-frame model', async () => {
    const built = await takeGraph({ prompt: 'sing', width: 544, height: 736, frames: 124, turbo: false, first: media('face.png'), refs: [media('face.png')] })
    expectWired(built)
    expect(Object.values(built.graph).some((n) => n.class_type === 'MiniMaxH3ImageToVideo')).toBe(true)
    expect(Object.values(built.graph).filter((n) => n.class_type === 'LoadImage')).toHaveLength(1)
  })

  it('takes the joined clip from each take without its anchored opening, under the whole song', () => {
    const built = joinGraph([{ file: media('a.mp4'), skip: 0, frames: 240 }, { file: media('b.mp4'), skip: OVERLAP, frames: 100 }], 544, 736, { src: media('song.wav'), duration: 340 / 24 })
    const spec = timeline(built)
    expect(spec.video.every((v: { muted: boolean }) => v.muted)).toBe(true)
    expect(spec.audio).toEqual([{ src: 'comfyreel/song.wav [output]', start: 0, duration: 340 / 24, offset: 0 }])
  })
})

describe('whole-song takes', () => {
  it('cuts at the quietest moment between 6 and 14 seconds and keeps every take short enough', () => {
    const step = 0.05
    const duration = 61.3
    const rms = Array.from({ length: Math.round(duration / step) }, (_, i) => (Math.abs(i * step - 11) < 0.2 || Math.abs(i * step - 24.5) < 0.2 ? 0.01 : 0.5))
    const cuts = songCuts(rms, step, duration)
    expect(cuts[0]).toBe(0)
    expect(cuts[cuts.length - 1]).toBe(Math.round(duration * 24))
    expect(Math.abs(cuts[1] / 24 - 11)).toBeLessThan(0.3)
    expect(Math.abs(cuts[2] / 24 - 24.5)).toBeLessThan(0.3)
    for (let i = 1; i < cuts.length; i++) expect(alignFrames(OVERLAP + cuts[i] - cuts[i - 1])).toBeLessThanOrEqual(362)
  })

  it('chains the takes and joins them under the song', async () => {
    const plan: TakePlan = { prompt: 'sing', width: 544, height: 736, turbo: true, first: media('face.png'), refs: [media('face.png')], song: media('song.wav'), duration: 30, cuts: [0, 300, 720] }
    const first = await takeStep(plan, 0, [])
    expect(Object.values(first.graph).some((n) => n.class_type === 'MiniMaxH3ImageToVideo')).toBe(true)
    const second = await takeStep(plan, 1, [[media('t0.mp4')]])
    expect(second.graph.tvw.inputs.start_time).toBe((300 - OVERLAP) / 24)
    expect(second.graph.sb.inputs.start_index).toBe((300 - OVERLAP) / 24)
    const join = timeline(await takeStep(plan, 2, [[media('t0.mp4')], [media('t1.mp4')]]))
    expect(join.duration).toBe(30)
    expect(join.video.map((v: { duration: number }) => v.duration)).toEqual([300 / 24, 420 / 24])
  })
})

describe('continuous shots', () => {
  const part = (cut: boolean, duration: number, prompt = 'p'): Segment => ({ cut, duration, prompt, image: 'i' })
  const plan = [part(true, 15, 'a'), part(false, 15, 'b'), part(true, 10, 'c'), part(false, 10, 'd'), part(false, 15, 'e')]

  it('films each part as its own take by default, a continuing part carrying on the take before', () => {
    expect(takesOf(plan).map((t) => [t.cut, t.duration])).toEqual([[true, 15], [false, 15], [true, 10], [false, 10], [false, 15]])
    expect(planSystem(2, 30)).toContain('opens on the last frames of the part before it')
    expect(planSystem(2, 30)).toContain('counted from the start of that part')
  })

  it('in one pass joins the parts of one shot into a take of up to 30 s and starts a new one at each cut', () => {
    const takes = takesOf(plan, true)
    expect(takes.map((t) => [t.cut, t.duration])).toEqual([[true, 30], [true, 20], [false, 15]])
    expect(takes[0].prompt).toBe('a\nb')
    expect(planSystem(2, 30, true)).toContain('filmed together in one continuous take of up to 30 seconds')
  })

  it('samples a take longer than one run with context windows', async () => {
    const still = node('image', { outputs: [media('first.png')] }, 0)
    const take = node('video', { model: 'minimax-h3', settings: { ...defaultSettings('video'), mode: 'image', quality: 'fast', duration: 30, oneTake: true } }, 1)
    canvas(take, [still])
    const built = await buildGraph(take)
    expectWired(built)
    const cw = Object.values(built.graph).find((n) => n.class_type === 'MiniMaxH3ContextWindows')!
    expect(cw.inputs).toMatchObject({ context_length: 124, context_overlap: 39 })
    expect(Object.values(built.graph).find((n) => n.class_type === 'BasicGuider')!.inputs.model).toEqual(['cw', 0])
    expect(Object.values(built.graph).find((n) => n.class_type === 'PrimitiveFloat')!.inputs.value).toBe(30)
  })
})
