import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, classes, expectWired, media, named, node } from '../__tests__/graph'
import { buildGraph, gatherInputs, graphFor, missingInput, modeGraph, REF_GRAPH, resolveMentions } from './generate'
import type { MediaKind, VideoMode } from './models'
import { defaultSettings, type SettingsOf } from './settings'
import { imageSize, videoSize } from './size'
import { useReel } from '../canvas/store'
import { VACE } from '../tools/video/subjectVace'

const image = (name: string, y = 0, w = 1024, h = 768) => node('image', { name, outputs: [media(name, w, h)] }, y)
const video = (name: string, y = 0) => node('video', { name, outputs: [media(name, 1280, 720, 6)] }, y)
const audio = (name: string, y = 0) => node('audio', { name, outputs: [media(name)] }, y)
const text = (value: string, y = 0) => node('text', { text: value }, y)

const settings = <K extends MediaKind>(kind: K, over: Partial<SettingsOf[K]> = {}) => ({ ...defaultSettings(kind), ...over })

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('image graphs', () => {
  it('builds qwen text to image', async () => {
    const built = await buildGraph(canvas(node('image', { model: 'qwen-image-2.1', prompt: 'a fox', settings: settings('image', { count: 2 }) })))
    expectWired(built)
    expect(named(built.graph, 'latent').inputs.batch_size).toBe(2)
    expect(named(built.graph, 'prompt').inputs.prompt).toBe('a fox')
  })

  it('builds qwen edit with every reference image', async () => {
    const built = await buildGraph(canvas(node('image', { model: 'qwen-image-2.1' }), [text('put @cat on @dog'), image('cat', 1), image('dog', 2)]))
    expectWired(built)
    expect(built.graph.r0.inputs.image).toBe('comfyreel/dog [output]')
    expect(named(built.graph, 'prompt').inputs['images.image_2']).toEqual(['r0', 0])
    expect(named(built.graph, 'prompt').inputs.prompt).toBe('put image 1 on image 2')
  })

  it('builds z-image turbo with a fixed seed and steps', async () => {
    const built = await buildGraph(canvas(node('image', { model: 'z-image-turbo', settings: settings('image', { seed: 7, steps: 4 }) }), [text('a fox')]))
    expectWired(built)
    expect(named(built.graph, 'sampler').inputs).toMatchObject({ seed: 7, steps: 4 })
  })

  it('upscales 4K output with the model', async () => {
    const built = await buildGraph(canvas(node('image', { model: 'qwen-image-2.1', settings: settings('image', { resolution: '4K' }) }), [text('a fox')]))
    expectWired(built)
    expect(built.graph[built.result].inputs.images).toEqual(['u3', 0])
  })

  it('cuts out a transparent background', async () => {
    const built = await buildGraph(canvas(node('image', { model: 'qwen-image-2.1', settings: settings('image', { background: 'transparent' }) }), [text('a fox')]))
    expectWired(built)
    expect(built.graph[built.result].inputs.images).toEqual(['19:16', 0])
  })

  it('sizes a scene preset to the node settings', async () => {
    const built = await buildGraph(canvas(node('image', { op: { type: 'scene', scene: 'storyboard' }, prompt: 'a heist', settings: settings('image', { ratio: '1:1', resolution: '1K' }) })))
    expectWired(built)
    expect(named(built.graph, 'latent').inputs).toMatchObject({ width: 1024, height: 1024 })
  })

  it('routes image ops through opGraph', async () => {
    const built = await buildGraph(canvas(node('image', { op: { type: 'cutout' } }), [image('a.png')]))
    expectWired(built)
    expect(classes(built.graph)).toContain('SaveImage')
  })
})

describe('video graphs', () => {
  it('builds text to video', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', prompt: 'rain', settings: settings('video', { mode: 'text', duration: 30 }) }), [text('rain')]))
    expectWired(built)
    expect(named(built.graph, 'seconds').inputs.value).toBe(15)
  })

  it('builds image to video at the image aspect', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'image', quality: 'fast' }) }), [image('a.png', 0, 720, 1280)]))
    expectWired(built)
    const { width, height } = named(built.graph, 'prompt').inputs as { width: number; height: number }
    expect(width).toBeLessThan(height)
    expect(named(built.graph, 'turbo').inputs.value).toBe(true)
  })

  it('adds the last frame in frames mode', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'frames' }) }), [image('first.png', 0), image('last.png', 1)]))
    expectWired(built)
    expect(named(built.graph, 'prompt').inputs.last_frame).toEqual(['last', 0])
  })

  it('builds a reference video with every media kind', async () => {
    const target = node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'reference' }) })
    const built = await buildGraph(canvas(target, [image('a.png', 0), video('b.mp4', 1), audio('c.wav', 2), text('mix them', 3)]))
    expectWired(built)
    const cond = named(built.graph, 'prompt').inputs
    expect(cond['ref_images.ref_image_0']).toEqual(['ri0', 0])
    expect(cond['ref_videos.ref_video_0']).toEqual(['rc0', 0])
    expect(cond['ref_audios.ref_audio_0']).toEqual(['ra0', 0])
    expect(String(cond.prompt)).toContain('References: <Picture 1>, <Video 1>, <Audio 1>.')
  })

  it('builds a talking video from an image and audio', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'talking' }) }), [image('face.png', 0), audio('line.wav', 1)]))
    expectWired(built)
    expect(named(built.graph, 'guider').inputs.conditioning).toEqual(['tg', 0])
    expect(built.graph.ta.inputs.audio).toBe('comfyreel/line.wav [output]')
  })

  it('builds a VACE video edit', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'videoEdit' }) }), [video('a.mp4', 0), text('make it snow', 1)]))
    expectWired(built)
    expect(built.result).toBe('o2')
    expect(built.graph.c4.inputs.reference_image).toEqual(['f1', 0])
  })

  it('adds motion control from a motion node', async () => {
    const motion = node('video', { op: { type: 'motion', kind: 'pose', size: 480 }, outputs: [media('pose.mp4')] }, 1)
    const target = canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'image' }) }), [image('a.png', 0), motion])
    expect(gatherInputs(target).control).toBe(media('pose.mp4'))
    expectWired(await buildGraph(target))
  })
})

describe('audio graphs', () => {
  it('builds kokoro speech with the language of the text', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'kokoro', settings: settings('audio', { voice: 'bf_emma' }) }), [text('Hello there')]))
    expectWired(built)
    expect(named(built.graph, 'prompt').inputs).toMatchObject({ text: 'Hello there', lang: 'English (British)' })
  })

  it('builds IndexTTS cloning with an emotion vector', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'index-tts', settings: settings('audio', { emotion: 'Sad', speed: 1.2 }) }), [text('hi'), audio('voice.wav', 1)]))
    expectWired(built)
    expect(named(built.graph, 'prompt').class_type).toBe('easy indexTTSGenerate')
    expect(built.graph.emotion.inputs.Sad).toBe(0.8)
  })

  it('builds CosyVoice cloning with an instruction', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'cosyvoice', settings: settings('audio', { emotion: 'Happy' }) }), [text('hi'), audio('voice.wav', 1)]))
    expectWired(built)
    expect(built.graph.c3.class_type).toBe('FL_CosyVoice3_Instruct2')
    expect(built.graph.c1.inputs.audio).toBe('comfyreel/voice.wav [output]')
  })

  it('caps stable audio at 47 seconds', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'stable-audio', settings: settings('audio', { duration: 60 }) }), [text('rain')]))
    expectWired(built)
    expect(named(built.graph, 'latent').inputs.seconds).toBe(47)
  })

  it('builds ACE-Step music with lyrics', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'ace-step', settings: settings('audio', { lyrics: 'la la' }) }), [text('jazz')]))
    expectWired(built)
    expect(named(built.graph, 'prompt').inputs).toMatchObject({ tags: 'jazz', lyrics: 'la la' })
  })

  it('applies pitch, effects and volume to speech', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'kokoro', settings: settings('audio', { pitch: 2, volume: 0.5, soundEffect: 'robotic' }) }), [text('hi')]))
    expectWired(built)
    expect(built.graph[built.result].inputs.audio).toEqual(['volume', 0])
    expect(built.graph.volume.inputs.audio).toEqual(['fx', 0])
    expect(built.graph.fx.inputs.audio).toEqual(['pitch', 0])
  })
})

describe('graph choice', () => {
  it('picks the edit graph when an image is connected', () => {
    expect(graphFor(canvas(node('image', { model: 'qwen-image-2.1' })))).toBe('qwen-image-2.1-t2i.api.json')
    expect(graphFor(canvas(node('image', { model: 'qwen-image-2.1' }), [image('a.png')]))).toBe('edit-qwen-image-2.1.api.json')
  })

  it('has no model graph for ops', () => {
    expect(graphFor(canvas(node('image', { op: { type: 'cutout' } })))).toBe('')
  })

  it.each<[VideoMode, string]>([['text', 't2v'], ['image', 'i2v'], ['reference', REF_GRAPH], ['audioRef', REF_GRAPH], ['videoEdit', VACE]])('maps %s mode', (mode, graph) => {
    expect(modeGraph(mode, ['t2v', 'i2v'])).toBe(graph)
  })
})

describe('sizes and inputs', () => {
  it('snaps image sizes to 16', () => {
    expect(imageSize(settings('image', { ratio: '16:9', resolution: '1K' }))).toEqual([1360, 768])
    expect(imageSize(settings('image', { size: [100, 200] }))).toEqual([100, 200])
  })

  it('snaps video sizes to 32', () => {
    expect(videoSize(16 / 9)).toEqual([1344, 768])
    expect(videoSize(9 / 16, 1280 * 720)).toEqual([736, 1280])
  })

  it('resolves the longest mention first', () => {
    const names = { image: ['cat', 'cat hat'], video: [], audio: [] }
    expect(resolveMentions('@cat hat and @cat', names, { image: (i) => `#${i}`, video: String, audio: String })).toBe('#1 and #0')
  })

  it('gathers upstream media in canvas order', () => {
    const target = canvas(node('video'), [image('b.png', 2), image('a.png', 1), text('go', 0), node('image', { name: 'empty' }, 3)])
    const inputs = gatherInputs(target)
    expect(inputs.images).toEqual([media('a.png', 1024, 768), media('b.png', 1024, 768)])
    expect(inputs.names.image).toEqual(['a.png', 'b.png'])
    expect(inputs.prompt).toBe('go')
  })

  it('reports what a node still needs', () => {
    expect(missingInput(canvas(node('image')))).toBe('promptOrMedia')
    expect(missingInput(canvas(node('image', { op: { type: 'cutout' } })))).toBe('media')
    expect(missingInput(canvas(node('image', { op: { type: 'cutout' } }), [image('a.png')]))).toBeNull()
    expect(missingInput(canvas(node('audio', { model: 'cosyvoice' }), [text('hi')]))).toBe('media')
  })
})
