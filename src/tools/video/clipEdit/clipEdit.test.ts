import { describe, expect, it } from 'vitest'

import { canvas, classes, expectBuilt, media, node } from '../../../__tests__/graph'
import { buildGraph } from '../../../generation/generate'
import { chainDef } from '../../../generation/chains'
import { useWorkflowConfig } from '../../../generation/customWorkflows'
import { h3Grid } from './h3'
import { KIND, windowsOf, type ClipPlan } from './plan'
import { vaceGrid } from './vace'
import { cameraMoves, changedRegion, inFront, withFootprint } from './region'
import { applyPrompt } from './prompts'
import type { ClipEditOp } from './op'

const CLIP = `${media('cafe.mp4', 1344, 768, 2.5)}&audio`
const FRAME = media('frame.png', 1344, 768)
const EDITED = media('edited.png', 1344, 768)
const AREA = { region: media('region.png'), footprint: media('foot.png'), front: [media('p0.png')], moving: false, share: 0.3 }

async function plan(op: Partial<ClipEditOp> & Pick<ClipEditOp, 'mode'>, clip = CLIP) {
  const source = node('video', { outputs: [clip] }, 0)
  const frame = node('image', { outputs: [EDITED] }, 50)
  const target = canvas(node('video', { op: { type: 'clipEdit', text: '把外套改成红色皮夹克', at: 0, frame: FRAME, ...op } }, 100), [source, frame])
  const built = await buildGraph(target)
  return { built, target, data: built.chain!.data as ClipPlan }
}

describe('clip edit frame grids and windows', () => {
  it('pads to each model grid', () => {
    expect([vaceGrid(60), vaceGrid(61), vaceGrid(124)]).toEqual([61, 61, 125])
    expect([h3Grid(60), h3Grid(56), h3Grid(124)]).toEqual([73, 56, 124])
  })

  it('makes one window when the clip fits and overlapping ones when it does not', () => {
    expect(windowsOf(60, 0, 'vace')).toEqual([{ from: 0, n: 60, grid: 61, edited: 0 }])
    const w = windowsOf(240, 0, 'vace')
    expect(w.map((x) => [x.from, x.n])).toEqual([[0, 81], [72, 81], [144, 81], [216, 24]])
    expect(w[1].guide).toEqual({ step: 0, side: 'start', count: 9 })
    expect(w.every((x) => x.grid >= x.n)).toBe(true)
  })

  it('starts from the window holding the reference frame and guides the earlier ones backwards', () => {
    const w = windowsOf(240, 100, 'vace')
    expect(w[0]).toMatchObject({ from: 72, edited: 28 })
    expect(w.find((x) => x.from === 0)?.guide).toMatchObject({ side: 'end', count: 9 })
    expect(w.find((x) => x.from === 144)?.guide).toMatchObject({ step: 0, side: 'start' })
  })
})

describe('clip edit graphs', () => {
  it('tracks clicked parts, then carries the edited frame through the clip on Wan VACE and pastes it back with the sound', async () => {
    const jacket = { points: [[0.8, 0.7]] as [number, number][], noun: 'jacket', scope: [0.5, 0.2, 0.5, 0.8] as [number, number, number, number], text: 'x', look: 'a red leather jacket' }
    const { built, target, data } = await plan({ mode: 'part', engine: 'vace', parts: [jacket] })
    expect(built.chain!.kind).toBe(KIND)
    expect(data).toMatchObject({ engine: 'vace', masked: true, frames: 60, work: [1008, 576] })
    await expectBuilt(built, target)
    const def = chainDef(KIND)!
    const mask = (await def.step(target, built.chain!, 0, [])).graph
    expect(classes(mask)).toEqual(expect.arrayContaining(['SAM3_Detect', 'SAM3_VideoTrack', 'SaveVideo']))
    const apply = (await def.step(target, built.chain!, 1, [[media('mask.mp4')]])).graph
    expect(apply.c4.inputs.length).toBe(61)
    expect(apply.c1.inputs.text).toContain('The jacket is now a red leather jacket')
    expect(apply.s1.inputs.audio).toEqual(['v2', 1])
    expect(apply.e1.inputs.image).toContain('edited.png')
  })

  it('runs a part on MiniMax H3 with a latent noise mask and the edited frame as <Picture 1>', async () => {
    const { built, target } = await plan({ mode: 'part', engine: 'h3', parts: [{ points: [[0.8, 0.7]], text: 'x' }] })
    const g = (await chainDef(KIND)!.step(target, built.chain!, 1, [[media('mask.mp4')]])).graph
    expect(classes(g)).toEqual(expect.arrayContaining(['SetLatentNoiseMask', 'LTXVConcatAVLatent', 'MiniMaxH3ReferenceToVideo', 'AudioConcat']))
    expect(g.c1.inputs).toMatchObject({ length: 73, 'ref_images.ref_image_0': ['r1', 0] })
    expect(g.c1.inputs.prompt).toContain('<Picture 1>')
    expect(g.x1.inputs).toMatchObject({ steps: 20, sampler_name: 'euler_ancestral' })
    expect(Object.values(g).some((n) => typeof n.inputs.lora_name === 'string' && n.inputs.lora_name.includes('turbo'))).toBe(false)
  })

  it('holds a changed area still, cuts the tracked people in front out of it and turns a moving camera away', async () => {
    const still = await plan({ mode: 'area', engine: 'vace', look: 'A snowy street.', area: AREA })
    const g = (await chainDef(KIND)!.step(still.target, still.built.chain!, 0, [])).graph
    expect(g.rl.inputs.image).toContain('foot.png')
    expect(g.fs.inputs.operation).toBe('subtract')
    expect(g.fg.inputs.expand).toBe(-3)
    await expect(plan({ mode: 'area', engine: 'vace', look: 'Snow.', area: { ...AREA, moving: true } })).rejects.toThrow('ce.needStill')
    const whole = await plan({ mode: 'whole', area: { ...AREA, moving: true } })
    expect(whole.data).toMatchObject({ masked: false })
  })

  it('edits the whole clip on H3 with the source as <Video 1>, without a mask step when the edit changed the whole frame', async () => {
    const { built, target, data } = await plan({ mode: 'whole', area: { front: [], moving: false, share: 0.9 } })
    expect(data).toMatchObject({ engine: 'h3', masked: false })
    expect(built.chain!.steps).toBe(1)
    const g = (await chainDef(KIND)!.step(target, built.chain!, 0, [])).graph
    expect(g.c1.inputs['ref_videos.ref_video_0']).toEqual(['vs', 0])
    expect(g.x1.class_type).toBe('SamplerCustomAdvanced')
    expect(g.c1.inputs.prompt).toContain('<Video 1> is the source video')
    expect(g.o10).toBeUndefined()
  })

  it('joins long clips from windows that take their first frames from the window before', async () => {
    const { built, target, data } = await plan({ mode: 'part', engine: 'vace', parts: [{ points: [[0.5, 0.5]], text: 'x' }] }, `${media('long.mp4', 864, 480, 10)}&audio`)
    expect(data.windows.length).toBe(4)
    expect(built.chain!.steps).toBe(6)
    await expectBuilt(built, target)
    const second = (await chainDef(KIND)!.step(target, built.chain!, 2, [[media('mask.mp4')], [media('w0.mp4')]])).graph
    expect(second.gd1.inputs.file).toContain('w0.mp4')
    expect(second.s2.inputs.filename_prefix).toBe('comfyreel/clipedit-part')
  })

  it('runs the user workflow for the apply step and fits its result to the source', async () => {
    const workflow = {
      1: { class_type: 'LoadVideo', inputs: { file: 'x.mp4' }, _meta: { title: '@video' } },
      2: { class_type: 'LoadImage', inputs: { image: 'x.png' }, _meta: { title: '@image' } },
      3: { class_type: 'LoadVideo', inputs: { file: 'm.mp4' }, _meta: { title: '@mask' } },
      4: { class_type: 'CLIPTextEncode', inputs: { text: '' }, _meta: { title: '@prompt' } },
      5: { class_type: 'PrimitiveInt', inputs: { value: 1 }, _meta: { title: '@frames' } },
      6: { class_type: 'GetVideoComponents', inputs: { video: ['1', 0] } },
      7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' }, _meta: { title: '@save' } },
    }
    const fetched = globalThis.fetch
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => (String(input).includes('/custom-workflows/applyEdit/')
      ? Response.json(workflow) : fetched(input, init))) as typeof fetch
    useWorkflowConfig.setState({ tools: { subjectModify: 'mine.json' } })
    try {
      const { built, target, data } = await plan({ mode: 'part', parts: [{ points: [[0.5, 0.5]], text: 'x' }] })
      expect(data).toMatchObject({ engine: 'custom', custom: 'mine.json' })
      const g = (await chainDef(KIND)!.step(target, built.chain!, 1, [[media('mask.mp4')]])).graph
      expect(g.u_3.inputs.file).toContain('mask.mp4')
      expect(g.u_5.inputs.value).toBe(60)
      expect(g.u_7).toBeUndefined()
      expect(g.fit.inputs.length).toBe(60)
      expect(g.s2.class_type).toBe('SaveVideo')
    } finally {
      globalThis.fetch = fetched
      useWorkflowConfig.setState({ tools: {} })
    }
  })

  it('carries the source clip video LoRAs onto the H3 steps of the chain', async () => {
    const settings = { ratio: '16:9', quality: 'standard', resolution: '720p', count: 1, duration: 5, loras: [{ name: 'style.safetensors', strength: 0.8 }] }
    const source = node('video', { outputs: [CLIP], model: 'minimax-h3', settings }, 0)
    const frame = node('image', { outputs: [EDITED] }, 50)
    const target = canvas(node('video', { op: { type: 'clipEdit', mode: 'part', engine: 'h3', text: 'x', at: 0, frame: FRAME, parts: [{ points: [[0.5, 0.5]], text: 'x' }] } }, 100), [source, frame])
    const built = await buildGraph(target)
    expect(built.chain!.loras).toEqual([{ name: 'style.safetensors', strength: 0.8 }])
  })

  it('words the apply prompt for each model', () => {
    expect(applyPrompt('area', 'vace', 'x', 'A snowy street.', undefined)).toMatch(/^A snowy street\./)
    expect(applyPrompt('area', 'h3', 'x', 'A snowy street.', undefined)).toContain('<Picture 1>')
  })
})

describe('changed region', () => {
  const W = 64
  const H = 36
  const frame = (paint: (x: number, y: number) => number) => {
    const d = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([paint(x, y), paint(x, y), paint(x, y), 255], (y * W + x) * 4)
    return d
  }
  const src = frame(() => 100)
  const edited = frame((x, y) => ((x < 20 && y < 20) || (x > 44 && y > 20) ? 200 : 100))

  it('keeps every patch the edit changed, or with a hint only the patches reaching into it', () => {
    expect(changedRegion(src, edited, W, H).share).toBeGreaterThan(0.2)
    const hint = new Uint8Array(W * H)
    hint[5 * W + 5] = 1
    const { region } = changedRegion(src, edited, W, H, hint)
    expect(region[5 * W + 5]).toBe(1)
    expect(region[30 * W + 60]).toBe(0)
  })

  it('adds the parts of people in front that lie inside the region', () => {
    const region = new Uint8Array(W * H)
    for (let x = 0; x < W; x++) region[10 * W + x] = 1
    const person = new Uint8Array(W * H)
    person[10 * W + 30] = 1
    region[10 * W + 30] = 0
    person[20 * W + 30] = 1
    expect(inFront([person], region)).toHaveLength(1)
    const out = withFootprint(region, [person], W, H)
    expect(out[10 * W + 30]).toBe(1)
    expect(out[20 * W + 30]).toBe(0)
  })

  it('tells a moving camera from people moving in a still shot', () => {
    const a = new Uint8Array(100).fill(50)
    const people = a.map((v, i) => (i < 20 ? 200 : v))
    const pan = a.map((_, i) => (i * 7) % 255)
    expect(cameraMoves([a, people])).toBe(false)
    expect(cameraMoves([a, pan])).toBe(true)
  })
})
