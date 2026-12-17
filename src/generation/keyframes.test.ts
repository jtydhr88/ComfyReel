import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, expectBuilt, media, node } from '../__tests__/graph'
import { useReel, type ReelNode } from '../canvas/store'
import { OVERLAP } from './continuation'
import { buildGraph } from './generate'
import { keyframeSlots, keyframeSpans, keyframesProblem, keyframeStep, keyframeTimes, parseKeyframes } from './keyframes'
import { defaultSettings } from './settings'
import { placeKeyframe } from './ui/Keyframes'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const still = (name: string, y: number, w = 1536, h = 640) => node('image', { name, outputs: [media(name, w, h)] }, y)

const timeline = (built: { graph: Record<string, { inputs: Record<string, unknown> }> }) => JSON.parse(String(built.graph.j.inputs.timeline))

describe('keyframe times', () => {
  it('spreads missing times evenly with the last keyframe at the end', () => {
    expect(keyframeTimes([{}, {}, {}], 10)).toEqual([0, 5, 10])
    expect(keyframeTimes([{}, {}, {}, { at: 6 }], 12)).toEqual([0, 2, 4, 6])
    expect(keyframeTimes([{ at: 3 }, { at: 4 }], 8)).toEqual([0, 4])
  })

  it('lands every keyframe on a frame the takes can reach and adds a tail after an early last keyframe', () => {
    const spans = keyframeSpans([0, 3.5, 7], 10)
    expect(spans.tail).toBe(true)
    expect(spans.lengths.every((l) => l % 17 === 5)).toBe(true)
    expect(spans.at.map((f, i) => Math.abs(f / 24 - [0, 3.5, 7][i]))).toSatisfy((d: number[]) => d.every((x) => x <= 0.36))
    expect(spans.keep).toEqual([spans.lengths[0], spans.lengths[1] - OVERLAP, 240 - spans.at[2] - 1])
    expect(spans.frames).toBe(240)
    expect(spans.keep.reduce((a, b) => a + b, 0)).toBe(240)
  })

  it('ends on the last keyframe when it is at the end', () => {
    const spans = keyframeSpans([0, 4, 8], 8)
    expect(spans.tail).toBe(false)
    expect(spans.frames).toBe(spans.at[2] + 1)
    expect(spans.lengths).toHaveLength(2)
  })

  it('reports keyframes too close, too far or past the end', () => {
    expect(keyframesProblem(3, [0, 4, 8], 8)).toBeNull()
    expect(keyframesProblem(1, [0], 8)).toBeTruthy()
    expect(keyframesProblem(3, [0, 0.5, 8], 8)).toBe('kf.gap')
    expect(keyframesProblem(2, [0, 15], 15)).toBe('kf.gap')
    expect(keyframesProblem(2, [0, 6], 5)).toBeTruthy()
    expect(keyframesProblem(2, [0, 2], 20)).toBe('kf.tail')
  })

  it('keeps a dragged pin between its neighbours', () => {
    expect(placeKeyframe([0, 4, 8], 1, 7.9, 10)).toBe(7)
    expect(placeKeyframe([0, 4, 8], 1, 0.2, 10)).toBe(1)
    expect(placeKeyframe([0, 4, 8], 2, 12, 10)).toBe(10)
    expect(placeKeyframe([0, 4, 8], 0, 3, 10)).toBe(0)
  })
})

describe('keyframe slots', () => {
  it('follows the saved order and appends newly linked images', () => {
    const [a, b, c] = [still('a.png', 0), still('b.png', 1), still('c.png', 2)]
    const video = canvas(node('video', { settings: { ...defaultSettings('video'), keyframes: [{ node: c.id, prompt: 'turn' }, { node: a.id, at: 0 }, { node: 'gone' }] } }), [a, b, c])
    const slots = keyframeSlots(video)
    expect(slots.map((s) => s.name)).toEqual(['c.png', 'a.png', 'b.png'])
    expect(slots[0].prompt).toBe('turn')
  })

  it('validates agent keyframe lists against the linked images', () => {
    expect(parseKeyframes([{ node: 'i-1' }, { node: 'i-2', at: 4, prompt: 'run' }], ['i-1', 'i-2'])).toEqual([{ node: 'i-1' }, { node: 'i-2', at: 4, prompt: 'run' }])
    expect(parseKeyframes(null, [])).toBeUndefined()
    expect(() => parseKeyframes({}, [])).toThrow('keyframes must be a list')
    expect(() => parseKeyframes([{ node: 'i-9' }], ['i-1'])).toThrow('i-9 is not an image node linked into this video')
    expect(() => parseKeyframes([{ node: 'i-1', at: 2 }], ['i-1'])).toThrow('first keyframe opens the video')
    expect(() => parseKeyframes([{ node: 'i-1' }, { node: 'i-2', at: 'soon' }], ['i-1', 'i-2'])).toThrow('at must be seconds')
  })
})

describe('keyframe takes', () => {
  const keyed = (keyframes = undefined as undefined | { node: string; at?: number; prompt?: string }[], duration = 10): [ReelNode, ReelNode[]] => {
    const frames = [still('a.png', 0), still('b.png', 1), still('c.png', 2)]
    const settings = { ...defaultSettings('video'), mode: 'keyframes' as const, duration, resolution: '480p', quality: 'fast', keyframes: keyframes?.map((k, i) => ({ ...k, node: frames[i].id })) }
    return [canvas(node('video', { model: 'minimax-h3', prompt: 'a heron over a lake', settings }), frames), frames]
  }

  it('plans first/last-frame takes, an anchored tail and the join', async () => {
    const [video] = keyed([{ node: '' }, { node: '', at: 3.5, prompt: 'it lands' }, { node: '', at: 7 }])
    const built = await buildGraph(video)
    expect(built.chain?.kind).toBe('keyframes')
    expect(built.chain?.steps).toBe(4)
    await expectBuilt(built, video)
    const plan = built.chain!.data as Parameters<typeof keyframeStep>[0]
    expect(plan.width / plan.height).toBeGreaterThan(2)
    const first = await keyframeStep(plan, 0, [])
    expect(first.graph.lf.inputs.image).toBe('comfyreel/b.png [output]')
    expect(Object.values(first.graph).find((n) => n.class_type === 'MiniMaxH3ImageToVideo')!.inputs.first_frame).toBeDefined()
    const second = await keyframeStep(plan, 1, [[media('k0.mp4')]])
    expect(second.graph.tvw.inputs).toMatchObject({ start_time: (plan.spans.lengths[0] - OVERLAP) / 24, duration: OVERLAP / 24 })
    expect(second.graph.tg.inputs.audio).toEqual(['tvc', 1])
    expect(String(Object.values(second.graph).find((n) => n.class_type === 'MiniMaxH3ImageToVideo')!.inputs.prompt)).toContain('it lands')
    const tail = await keyframeStep(plan, 2, [[media('k0.mp4')], [media('k1.mp4')]])
    expect(tail.graph.lf).toBeUndefined()
    const join = timeline(await keyframeStep(plan, 3, [[media('k0.mp4')], [media('k1.mp4')], [media('k2.mp4')]]))
    expect(join.duration).toBe(10)
    expect(join.video.map((v: { offset: number }) => v.offset)).toEqual([0, OVERLAP / 24, OVERLAP / 24])
  })

  describe('with a connected recording', () => {
    const planned = async (seconds: number) => {
      const frames = [still('a.png', 0), still('b.png', 1), still('c.png', 2)]
      const voice = node('audio', { name: 'voice', outputs: [media('voice.flac', 0, 0, seconds)] }, 3)
      const keyframes = [{ node: frames[0].id }, { node: frames[1].id, at: 3.5 }, { node: frames[2].id, at: 7 }]
      const settings = { ...defaultSettings('video'), mode: 'keyframes' as const, duration: 10, resolution: '480p', keyframes }
      const video = canvas(node('video', { model: 'minimax-h3', prompt: 'two friends talk', settings }), [...frames, voice])
      const built = await buildGraph(video)
      await expectBuilt(built, video)
      return built.chain!.data as Parameters<typeof keyframeStep>[0]
    }
    const done = [[media('k0.mp4')], [media('k1.mp4')], [media('k2.mp4')]]

    it('samples every take against its own stretch of the recording', async () => {
      const plan = await planned(10)
      for (let i = 0; i < 3; i++) {
        const { graph } = await keyframeStep(plan, i, done)
        const start = i ? (plan.spans.at[i] + 1 - OVERLAP) / 24 : 0
        expect(graph.sb.inputs).toMatchObject({ start_index: start, duration: plan.spans.lengths[i] / 24 })
        expect(graph.sg.class_type).toBe('MiniMaxH3AddGuide')
      }
    })

    it('lines the stretches up with where each take lands in the joined video', async () => {
      const plan = await planned(10)
      const join = timeline(await keyframeStep(plan, 3, done))
      for (let i = 1; i < 3; i++) {
        const { graph } = await keyframeStep(plan, i, done)
        expect(graph.sb.inputs.start_index).toBeCloseTo(join.video[i].start - join.video[i].offset)
      }
    })

    it('keeps the picture guide of a continuing take and replaces only its sound guide', async () => {
      const { graph } = await keyframeStep(await planned(10), 1, done)
      expect(graph.tg.inputs.image).toBeDefined()
      expect(graph.tg.inputs.audio).toBeUndefined()
      expect(graph.sg.inputs.positive).toEqual(['tg', 0])
    })

    it('lays the recording over the joined video', async () => {
      const join = timeline(await keyframeStep(await planned(10), 3, done))
      expect(join.audio).toEqual([{ src: 'comfyreel/voice.flac [output]', start: 0, duration: 10, offset: 0 }])
      expect(join.video.every((v: { muted?: boolean }) => v.muted)).toBe(true)
    })

    it('leaves takes that begin after a short recording has ended to make their own sound', async () => {
      const plan = await planned(3)
      expect((await keyframeStep(plan, 0, done)).graph.sg).toBeDefined()
      expect((await keyframeStep(plan, 2, done)).graph.sg).toBeUndefined()
      const join = timeline(await keyframeStep(plan, 3, done))
      expect(join.video.map((v: { muted?: boolean }) => !!v.muted)).toEqual([true, false, false])
      expect(join.audio[0].duration).toBe(3)
    })
  })

  it('stops with a clear error when keyframes are too close', async () => {
    const [video] = keyed([{ node: '' }, { node: '', at: 0.4 }, { node: '' }], 10)
    await expect(buildGraph(video)).rejects.toThrow('kf.gap')
  })
})
