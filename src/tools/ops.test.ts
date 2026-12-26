import { describe, expect, it, vi } from 'vitest'

import { canvas, classes, expectBuilt, expectWired, media, named, node } from '../__tests__/graph'
import type { Inputs } from '../generation/generate'
import { samGraph } from '../generation/ops'
import { anglePrompt } from './image/angles/op'
import { AGENT_TOOLS, agentOp, opGraph, opMissing, opOutput, OPS, readsPrompt, type Op } from './ops'

vi.mock('./video/findTarget', () => ({ findTarget: async () => [[0.1, 0.2, 0.3, 0.4]] }))
vi.mock('./video/clipEdit/derive', async (load) => ({
  ...(await load<object>()),
  grabFrameAt: async () => media('frame.png', 1280, 720),
  maskBits: async () => new Uint8Array(4).fill(1),
  uploadHole: async () => media('hole.png', 1280, 720),
  areaOf: async () => ({ region: media('region.png'), footprint: media('foot.png'), front: [], moving: false, share: 0.3 }),
}))
vi.mock('../platform/comfy/queue', async (load) => ({
  ...(await load<object>()),
  queuePrompt: async () => 'prompt',
  waitForFiles: async () => [media('part.png', 1280, 720)],
}))
vi.mock('./image/layerPixels', () => ({
  // one 2x1 layer showing the source's left pixel
  readPictures: async (srcs: string[]) => ({
    pictures: srcs.map((_, i) => ({ data: new Uint8ClampedArray(i ? [9, 9, 9, 255, 9, 9, 9, 255] : [9, 9, 9, 255, 0, 0, 0, 0]), w: 2, h: 1 })),
    natural: srcs.map(() => [4, 2]),
  }),
  uploadMask: async () => 'comfyreel/mask.png [input]',
  uploadCrop: async () => ({ src: 'comfyreel/layer.png [input]', aspect: 1 }),
}))

const IMAGE = media('a.png', 1024, 768)
const VIDEO = media('a.mp4', 1280, 720, 6)
const AUDIO = media('a.wav')
const MASK = media('mask.png', 1024, 768)

const inputs = (over: Partial<Inputs> = {}): Inputs => ({ prompt: '', images: [IMAGE], videos: [VIDEO], audios: [], names: { image: [], video: [], audio: [] }, ...over })

type Case = [string, Op, Partial<Inputs>?]

const IMAGE_OPS: Case[] = [
  ['scene with image', { type: 'scene', scene: 'storyboard' }],
  ['scene without image', { type: 'scene', scene: 'storyboard' }, { images: [] }],
  ['upscale x4', { type: 'upscale', factor: 4 }],
  ['upscale x2', { type: 'upscale', factor: 2 }],
  ['cutout', { type: 'cutout' }],
  ['outpaint by ratio', { type: 'outpaint', ratio: '16:9', count: 2, resolution: '2K' }],
  ['outpaint by pads', { type: 'outpaint', pads: { left: 10, top: 0, right: 10, bottom: 0 } }],
  ['angles', { type: 'angles', h: 90, v: 30, zoom: 5, prompt: 'keep the hat' }],
  ['relight', { type: 'relight', direction: 'left', brightness: 0.8 }],
  ['relight with reference', { type: 'relight', ref: media('ref.png') }],
  ['panorama from image', { type: 'panorama' }],
  ['panorama from text', { type: 'panorama' }, { images: [] }],
  ['layers', { type: 'layers', count: 3 }],
  ['vectorize', { type: 'vectorize' }],
  ['trace', { type: 'trace' }],
  ['inpaint', { type: 'inpaint', mask: MASK, refs: [media('r.png')], count: 2, ratio: '1:1', resolution: '1K' }],
  ['erase with qwen', { type: 'erase', mask: MASK, resolution: '2K' }],
  ['erase with lama', { type: 'erase', mask: MASK, model: 'lama', ratio: '4:3' }],
  ['erase with lama batch', { type: 'erase', mask: MASK, model: 'lama', count: 3, ratio: '4:3', target: 'cup' }],
  ['move object', { type: 'moveObject', hole: MASK, layer: media('layer.png') }],
  ['move object with mask', { type: 'moveObject', hole: MASK, layer: media('layer.png'), mask: MASK }],
  ['mockup', { type: 'mockup', baked: media('baked.png') }],
  ['mood', { type: 'mood', refs: [media('m.png')], count: 2, ratio: '3:4', resolution: '4K' }],
  ['replace text', { type: 'replaceText', edits: [['SALE', 'OPEN']] }],
]

const VIDEO_OPS: Case[] = [
  ['video upscale', { type: 'videoUpscale', long: 1920 }],
  ['extract audio', { type: 'extractAudio' }],
  ['mute video', { type: 'muteVideo' }],
  ['trim video', { type: 'trimVideo', start: 1, duration: 2 }],
  ['remove subtitles', { type: 'removeSubtitles' }],
  ['remove object', { type: 'removeObject', target: 'the cup' }],
  ['remove subtitles in boxes', { type: 'removeSubtitles', boxes: [[0, 600, 1280, 100]] }],
  ['extend', { type: 'extend', seconds: 5, join: true }],
  ['extend without join', { type: 'extend', seconds: 5, join: false }],
  ['reshoot', { type: 'reshoot', segments: [{ start: 1, end: 3 }] }],
  ['free reshoot', { type: 'reshoot', segments: [{ start: 0, end: 6 }], free: true }],
  ['crop video', { type: 'cropVideo', x: 0.1, y: 0.1, w: 0.5, h: 0.5 }],
  ['matting by points', { type: 'matting', target: '', points: [[0.5, 0.5]], color: '#00b140' }],
  ['matting by text', { type: 'matting', target: 'person', points: [], image: media('bg.png') }],
  ['matting alpha', { type: 'matting', target: '', points: [] }, { videos: [`${VIDEO}&audio`] }],
  ['depth motion', { type: 'motion', kind: 'depth', size: 480 }],
  ['pose motion', { type: 'motion', kind: 'pose', size: 720 }],
  ['video switch', { type: 'videoSwitch', images: [media('s.png')], text: 'a robot', control: 'depth' }],
  ['subject edit', { type: 'subjectEdit', marks: [{ points: [[0.4, 0.5]], text: 'a cat', image: media('cat.png') }] }],
  ['subject remove', { type: 'subjectEdit', marks: [{ points: [], box: [0.1, 0.1, 0.2, 0.2], text: '' }], remove: true }],
  ['edit the reference frame', { type: 'firstFrame', text: '改成夜晚', at: 0, frame: media('frame.png') }],
  ['edit a marked part of the reference frame', { type: 'firstFrame', text: '把外套改成红色', at: 3, frame: media('frame.png'), mask: MASK }],
  ['apply a part edit', { type: 'clipEdit', mode: 'part', text: 'x', at: 0, frame: media('frame.png'), parts: [{ points: [[0.5, 0.5]], text: 'x' }] }],
  ['apply an area edit on H3', { type: 'clipEdit', mode: 'area', engine: 'h3', text: 'x', at: 10, frame: media('frame.png'), look: 'Snow.' }],
  ['apply a whole-clip edit', { type: 'clipEdit', mode: 'whole', text: 'x', at: 0 }],
]

const AUDIO_OPS: Case[] = [
  ['trim audio', { type: 'trimAudio', start: 0.5, duration: 2 }, { audios: [AUDIO] }],
  ['speed audio', { type: 'speedAudio', rate: 1.5 }, { audios: [AUDIO] }],
  ['separate vocals from audio', { type: 'separate', stem: 'vocals' }, { audios: [AUDIO] }],
  ['separate instrumental from video', { type: 'separate', stem: 'instrumental' }],
  ['separate a sound', { type: 'separate', stem: 'sfx', sound: 'dog barking' }, { audios: [AUDIO] }],
  ['separate the residual', { type: 'separate', stem: 'residual', sound: 'dog barking' }, { audios: [AUDIO] }],
]

const CASES = [...IMAGE_OPS, ...VIDEO_OPS, ...AUDIO_OPS]

describe('opGraph wiring', () => {
  it.each(CASES)('%s', async (_, op, over) => {
    const target = node('image')
    await expectBuilt(await opGraph(op, inputs(over), 'extra words', target), target)
  })

  it('builds a smart edit from its connected video', async () => {
    const edit = canvas(node('video', { op: { type: 'concat' } }), [node('video', { outputs: [VIDEO] }, 1)])
    expectWired(await opGraph({ type: 'concat' }, inputs(), '', edit))
  })

  it('has a case for every registered op', () => {
    expect(new Set([...CASES.map(([, op]) => op.type), 'concat', 'film'])).toEqual(new Set(Object.keys(OPS)))
  })

  it.each(Object.entries(AGENT_TOOLS))('agent tool %s builds from default params', async (name) => {
    const [op, kind] = agentOp(name, name === 'scene' ? { scene: 'storyboard' } : {})
    expect(kind).toBe(opOutput(op))
    const target = node(kind)
    await expectBuilt(await opGraph(op, inputs({ audios: [AUDIO] }), '', target), target)
  })
})

describe('opGraph details', () => {
  it('uses the given upscale image over the input', async () => {
    const { graph } = await opGraph({ type: 'upscale', factor: 4, image: media('other.png') }, inputs(), '', node('image'))
    expect(named(graph, 'image').inputs.image).toBe('comfyreel/other.png [output]')
  })

  it('scales by a factor other than 4 after the model', async () => {
    const { graph } = await opGraph({ type: 'upscale', factor: 2 }, inputs(), '', node('image'))
    expect(graph['5'].inputs.scale_by).toBe(0.5)
    expect(named(graph, 'save').inputs.images).toEqual(['5', 0])
  })

  it('adds reference images to the edit prompt node', async () => {
    const { graph } = await opGraph({ type: 'inpaint', mask: MASK, refs: [media('r1.png'), media('r2.png')] }, inputs(), 'a hat', node('image'))
    expect(named(graph, 'prompt').inputs['images.image_2']).toEqual(['r0', 0])
    expect(named(graph, 'prompt').inputs['images.image_3']).toEqual(['r1', 0])
    expect(String(named(graph, 'prompt').inputs.prompt)).toContain('a hat')
  })

  it('repeats the batch for several outpaint results', async () => {
    const { graph } = await opGraph({ type: 'outpaint', ratio: '16:9', count: 3 }, inputs(), '', node('image'))
    expect(graph.c1.inputs.amount).toBe(3)
    expect(named(graph, 'sampler').inputs.latent_image).toEqual(['c1', 0])
  })

  it('centers outpaint padding to reach the ratio', async () => {
    const { graph } = await opGraph({ type: 'outpaint', ratio: '16:9' }, inputs(), '', node('image'))
    expect(named(graph, 'pad').inputs).toMatchObject({ left: 170, right: 171, top: 0, bottom: 0 })
  })

  it('erases with lama only for a single result', async () => {
    const one = await opGraph({ type: 'erase', mask: MASK, model: 'lama' }, inputs(), '', node('image'))
    expect(classes(one.graph)).not.toContain('KSampler')
    const many = await opGraph({ type: 'erase', mask: MASK, model: 'lama', count: 2 }, inputs(), '', node('image'))
    expect(classes(many.graph)).toContain('ImageBatch')
  })

  it('takes the traces around an erased thing from the redrawn picture too', async () => {
    const plain = await opGraph({ type: 'erase', mask: MASK }, inputs(), '', node('image'))
    expect(plain.graph.t6).toBeUndefined()
    expect(plain.graph.m9.inputs).toMatchObject({ destination: ['f4', 0], source: ['m1', 0] })
    const built = await opGraph({ type: 'erase', mask: MASK, traces: true }, inputs(), '', node('image'))
    expectWired(built)
    expect(String(named(built.graph, 'prompt').inputs.prompt)).toContain('shadow, reflection or glow')
    expect(built.graph.f1.inputs.mask).toEqual(['t6', 0])
    expect(built.graph.tb1.inputs).toMatchObject({ image1: built.graph.m5.inputs.source, image2: built.graph.m5.inputs.destination, blend_mode: 'difference' })
    expect(built.graph.td1.inputs).toMatchObject({ image1: built.graph.m5.inputs.destination, image2: built.graph.m5.inputs.source })
  })

  it('names the target in the erase prompt', async () => {
    const { graph } = await opGraph({ type: 'erase', mask: MASK, target: 'cup' }, inputs(), '', node('image'))
    expect(String(named(graph, 'prompt').inputs.prompt)).toContain('The cup was erased')
  })

  it('vectorizes the source picture into a saved SVG, with transparent parts as white', async () => {
    const { graph, result } = await opGraph({ type: 'vectorize' }, inputs(), '', node('image'))
    expect(named(graph, 'image').inputs.image).toBe('comfyreel/a.png [output]')
    expect(named(graph, 'svg').inputs).toMatchObject({ image: ['1', 0], mask: ['1', 1], temperature: 0 })
    expect(graph[result]).toMatchObject({ class_type: 'SaveSVGNode', inputs: { svg: ['3', 0], filename_prefix: 'comfyreel/vectorize' } })
  })

  it('traces the source picture into a saved SVG, with its transparency', async () => {
    const { graph, result } = await opGraph({ type: 'trace' }, inputs(), '', node('image'))
    expect(named(graph, 'image').inputs.image).toBe('comfyreel/a.png [output]')
    expect(named(graph, 'svg')).toMatchObject({ class_type: 'ComfyReelTraceSVG', inputs: { images: ['1', 0], mask: ['1', 1] } })
    expect(graph[result]).toMatchObject({ class_type: 'SaveSVGNode', inputs: { svg: ['2', 0], filename_prefix: 'comfyreel/trace' } })
  })

  it('writes a panorama latent at 2:1', async () => {
    const { graph } = await opGraph({ type: 'panorama' }, inputs({ images: [] }), '', node('image'))
    expect(named(graph, 'latent').inputs).toMatchObject({ width: 2048, height: 1024 })
  })

  it('completes a picture at its own aspect and size', async () => {
    const { graph } = await opGraph({ type: 'scene', scene: 'scene_completion' }, inputs({ images: [IMAGE] }), '', node('image'))
    expect(Object.values(graph).some((n) => n.class_type === 'EmptySD3LatentImage' || n.class_type === 'EmptyLatentImage')).toBe(false)
    expect(graph.u1).toBeUndefined()
  })

  it('builds even video upscale sizes', async () => {
    const { graph } = await opGraph({ type: 'videoUpscale', long: 1000 }, inputs(), '', node('image'))
    expect(graph.v5.inputs.width).toBe(1000)
    expect(graph.v5.inputs.height).toBe(562)
  })

  it('gives the upscale model the video frames at their own size, a few at a time in a node that can be cancelled', async () => {
    const { graph } = await opGraph({ type: 'videoUpscale', long: 1920 }, inputs(), '', node('image'))
    expect(graph.v3).toBeUndefined()
    expect(graph.v5).toMatchObject({ class_type: 'ComfyReelUpscaleFrames', inputs: { images: ['v2', 0], per_batch: 4 } })
    expect(graph.v7.inputs.images).toEqual(['v5', 0])
  })

  it('reads depth with Depth Anything 3 and the poses of the people with SDPose, from the clip at 24 frames a second', async () => {
    const depth = (await opGraph({ type: 'motion', kind: 'depth', size: 480 }, inputs(), '', node('video'))).graph
    expect(depth.m1r.inputs).toMatchObject({ fps: ['m1c', 2], rate: 24 })
    expect(depth.m2m.inputs.model_name).toBe('depth_anything_3_mono_large.safetensors')
    expect(depth.m2i.inputs).toMatchObject({ image: ['m1s', 0], resize_method: 'lower_bound_resize', mode: 'mono' })
    expect(Number(depth.m2i.inputs.resolution) % 14).toBe(0)
    expect(depth.ms.inputs.image).toEqual(['m2', 0])
    const pose = (await opGraph({ type: 'motion', kind: 'pose', size: 480 }, inputs(), '', node('video'))).graph
    expect(pose.m2m.inputs.ckpt_name).toBe('sdpose_wholebody_fp16.safetensors')
    expect(pose.m2k.inputs).toMatchObject({ model: ['m2m', 0], vae: ['m2m', 2], image: ['m1s', 0], bboxes: ['m2b', 0] })
    expect(pose.m2).toMatchObject({ class_type: 'SDPoseDrawKeypoints', inputs: { keypoints: ['m2k', 0], draw_body: true, draw_hands: true, draw_face: true } })
  })

  it('adds the source audio to matting when present', async () => {
    const { graph } = await opGraph({ type: 'matting', target: '', points: [] }, inputs({ videos: [`${VIDEO}&audio`] }), '', node('image'))
    expect(graph.m10).toMatchObject({ class_type: 'ComfyReelSaveWebm', inputs: { images: ['m8', 0], fps: ['m1c', 2], audio: ['m1c', 1] } })
  })

  it('merges stems into the instrumental track', async () => {
    const { graph } = await opGraph({ type: 'separate', stem: 'instrumental' }, inputs({ audios: [AUDIO] }), '', node('image'))
    expect(graph.s9.inputs.audio).toEqual(['s3', 0])
  })

  it('takes audio from the video when no audio is connected', async () => {
    const { graph } = await opGraph({ type: 'separate', stem: 'vocals' }, inputs(), '', node('image'))
    expect(graph.s1.inputs.audio).toEqual(['v2', 1])
  })

  it.each<[Exclude<Op, { type: 'concat' }>, Partial<Inputs>, string]>([
    [{ type: 'cutout' }, { images: [] }, 'connect a source image first'],
    [{ type: 'muteVideo' }, { videos: [] }, 'connect a source video first'],
    [{ type: 'trimAudio', start: 0, duration: 1 }, {}, 'connect a source audio first'],
    [{ type: 'separate', stem: 'vocals' }, { videos: [] }, 'connect a source audio or video first'],
  ])('rejects %j without its source', async (op, over, message) => {
    await expect(opGraph(op, inputs(over), '', node('image'))).rejects.toThrow(message)
  })
})

describe('opMissing', () => {
  it.each<[Op, Partial<Inputs>, boolean, string | null]>([
    [{ type: 'concat' }, { videos: [] }, false, 'media'],
    [{ type: 'concat' }, {}, false, null],
    [{ type: 'trimAudio', start: 0, duration: 1 }, {}, false, 'media'],
    [{ type: 'separate', stem: 'vocals' }, { videos: [], audios: [AUDIO] }, false, null],
    [{ type: 'panorama' }, { images: [], videos: [] }, false, null],
    [{ type: 'scene', scene: 'storyboard' }, { images: [] }, true, null],
    [{ type: 'scene', scene: 'storyboard' }, { images: [] }, false, 'prompt'],
    [{ type: 'scene', scene: 'multi_camera_grid_9' }, { images: [] }, true, 'image'],
    [{ type: 'scene', scene: 'continuous_storyboard_grid_25' }, {}, false, null],
    [{ type: 'cutout' }, { images: [] }, false, 'media'],
    [{ type: 'motion', kind: 'depth', size: 480 }, { images: [], videos: [VIDEO] }, false, null],
  ])('%j typed=%s', (op, over, typed, need) => {
    expect(opMissing(op, inputs(over), typed)).toBe(need)
  })
})

describe('op helpers', () => {
  it('only prompt-driven ops read the prompt', () => {
    expect(readsPrompt({ type: 'scene', scene: 'x' })).toBe(true)
    expect(readsPrompt({ type: 'cutout' })).toBe(false)
    expect(readsPrompt({ type: 'inpaint', mask: '' })).toBe(true)
  })

  it.each<[number, number, number, string]>([
    [0, 0, 5, '<qma> front view eye-level shot medium shot'],
    [100, -20, 2, '<qma> right side view low-angle shot wide shot'],
    [-45, 30, 8, '<qma> front-left quarter view elevated shot close-up'],
    [200, 60, 4, '<qma> back view high-angle shot medium shot'],
  ])('anglePrompt(%d, %d, %d)', (h, v, zoom, text) => {
    expect(anglePrompt(h, v, zoom)).toBe(text)
  })

  it('builds a SAM graph from points or a box', () => {
    const points = samGraph(IMAGE, { points: [{ x: 1.4, y: 2.6 }] })
    expectWired(points)
    expect(points.graph.s4.inputs.positive_coords).toBe('[{"x":1,"y":3}]')
    const box = samGraph(IMAGE, { box: { x: 1, y: 2, width: 3, height: 4 } })
    expect(box.graph.s4.inputs.bboxes).toEqual({ x: 1, y: 2, width: 3, height: 4 })
  })
})
