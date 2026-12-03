import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, classes, expectWired, media, named, node } from '../__tests__/graph'
import { buildGraph, controlOf, gatherInputs, graphFor, missingInput, modeGraph, plannedCounts, REF_GRAPH, resolveMentions } from './generate'
import type { MediaKind, VideoMode } from './models'
import { defaultSettings, type SettingsOf } from './settings'
import { imageSize, videoSize } from './size'
import { useGenDefaults } from './defaults'
import { useReel } from '../canvas/store'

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
    expect(named(built.graph, 'prompt').inputs.prompt).toBe('put <image1> on <image2>')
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

  it('leaves the names of mentioned inputs out of the prompt', async () => {
    const target = node('video', { model: 'minimax-h3', prompt: '@首帧 @尾帧  咖啡馆里的女生转身', settings: settings('video', { mode: 'frames' }) })
    const built = await buildGraph(canvas(target, [image('首帧', 0), image('尾帧', 1)]))
    expect(named(built.graph, 'prompt').inputs.prompt).toBe('咖啡馆里的女生转身')
    const still = await buildGraph(canvas(node('image', { model: 'z-image-turbo', prompt: 'a fox like @狐狸' }), [node('image', { name: '狐狸' }, 1)]))
    expect(named(still.graph, 'prompt').inputs.text).toBe('a fox like @狐狸')
  })

  it('takes the first and last frame in the order they were connected, then as reordered', async () => {
    const target = node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'frames' }) })
    const [first, last] = [image('first.png', 9), image('last.png', 1)]
    const built = await buildGraph(canvas(target, [first, last]))
    expect(String(named(built.graph, 'image').inputs.image)).toContain('first.png')
    expect(String(built.graph.last.inputs.image)).toContain('last.png')
    useReel.getState().moveLink(target.id, first.id, last.id)
    const swapped = await buildGraph(useReel.getState().nodes.find((n) => n.id === target.id)!)
    expect(String(named(swapped.graph, 'image').inputs.image)).toContain('last.png')
    expect(String(swapped.graph.last.inputs.image)).toContain('first.png')
  })

  it('builds a reference video with every media kind', async () => {
    const target = node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'reference' }) })
    const built = await buildGraph(canvas(target, [image('a.png', 0), video('b.mp4', 1), audio('c.wav', 2), text('mix them', 3)]))
    expectWired(built)
    const cond = named(built.graph, 'prompt').inputs
    expect(cond['ref_images.ref_image_0']).toEqual(['ri0', 0])
    expect(cond['ref_videos.ref_video_0']).toEqual(['rc0', 0])
    expect(cond['ref_audios.ref_audio_0']).toEqual(['ra0', 0])
    expect(String(cond.prompt)).toContain('References: <Picture 1>, <Video 1>, <Audio 2>.')
  })

  it('numbers mentioned audio after the soundtracks of the reference videos', async () => {
    const target = node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'reference' }) })
    const built = await buildGraph(canvas(target, [video('dance', 0), audio('beat', 1), image('girl', 2), text('@girl does @dance to @beat', 3)]))
    expect(String(named(built.graph, 'prompt').inputs.prompt)).toContain('<Picture 1> does <Video 1> to <Audio 2>')
  })

  it('builds a talking video from an image and audio', async () => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'talking' }) }), [image('face.png', 0), audio('line.wav', 1)]))
    expectWired(built)
    expect(named(built.graph, 'guider').inputs.conditioning).toEqual(['tg', 0])
    expect(built.graph.ta.inputs.audio).toBe('comfyreel/line.wav [output]')
  })

  it('adds motion control from a motion node', async () => {
    const motion = node('video', { op: { type: 'motion', kind: 'pose', size: 480 }, outputs: [media('pose.mp4')] }, 1)
    const target = canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'image' }) }), [image('a.png', 0), motion])
    expect(gatherInputs(target).control).toBe(media('pose.mp4'))
    expectWired(await buildGraph(target))
  })

  it('counts a first frame still rendering, and steers by the control at the strength set', async () => {
    const depth = node('video', { op: { type: 'motion', kind: 'depth', size: 480 }, outputs: [media('depth.mp4')] }, 1)
    const still = node('image', { prompt: 'render the shot' }, 2)
    const target = canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'image', controlStrength: 0.4 }) }), [still, depth])
    expect(plannedCounts(target)).toEqual({ images: 1, videos: 0, audios: 0 })
    expect(controlOf(target)?.id).toBe(depth.id)
    useReel.getState().patch(still.id, { outputs: [media('still.png')] })
    const built = await buildGraph(target)
    expect(Object.values(built.graph).find((n) => n.class_type === 'MiniMaxH3FunControlNetApply')!.inputs.strength).toBe(0.4)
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

  it('turns a pause mark into an ellipsis for IndexTTS instead of words it would read aloud', async () => {
    const built = await buildGraph(canvas(node('audio', { model: 'index-tts' }), [text('one<#1.5#>two'), audio('voice.wav', 1)]))
    expect(named(built.graph, 'prompt').inputs.text).toBe('one… two')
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

  it.each<[VideoMode, string]>([['text', 't2v'], ['image', 'i2v'], ['reference', REF_GRAPH], ['audioRef', REF_GRAPH]])('maps %s mode', (mode, graph) => {
    expect(modeGraph(mode, ['t2v', 'i2v'])).toBe(graph)
  })
})

describe('sizes and inputs', () => {
  it('snaps image sizes to 16', () => {
    expect(imageSize(settings('image', { ratio: '16:9', resolution: '1K' }))).toEqual([1360, 768])
    expect(imageSize(settings('image', { size: [100, 200] }))).toEqual([100, 200])
  })

  it.each([['480p', 864, 480], ['720p', 1280, 736], ['1080p', 1920, 1088]])('runs a text video at %s', async (resolution, width, height) => {
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'text', resolution }) }), [text('a cat', 0)]))
    expect(named(built.graph, 'prompt').inputs).toMatchObject({ width, height })
  })

  it('snaps video sizes to 32', () => {
    expect(videoSize(9 / 16, '720p')).toEqual([736, 1280])
    expect(videoSize(16 / 9, '480p')).toEqual([864, 480])
  })

  it('runs a node whose resolution names no video resolution at the default video resolution', async () => {
    useGenDefaults.setState({ videoResolution: '480p' })
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings: settings('video', { mode: 'text', resolution: '2K' }) }), [text('a cat', 0)]))
    expect(named(built.graph, 'prompt').inputs).toMatchObject({ width: 864, height: 480 })
    expect(videoSize(16 / 9)).toEqual([864, 480])
    useGenDefaults.setState({ videoResolution: '720p' })
  })

  it('resolves the longest mention first', () => {
    const names = { image: ['cat', 'cat hat'], video: [], audio: [] }
    expect(resolveMentions('@cat hat and @cat', names, { image: (i) => `#${i}`, video: String, audio: String })).toBe('#1 and #0')
  })

  it('gathers upstream media in the order it was connected', () => {
    const target = canvas(node('video'), [image('b.png', 2), image('a.png', 1), text('go', 0), node('image', { name: 'empty' }, 3)])
    const inputs = gatherInputs(target)
    expect(inputs.images).toEqual([media('b.png', 1024, 768), media('a.png', 1024, 768)])
    expect(inputs.names.image).toEqual(['b.png', 'a.png'])
    expect(inputs.prompt).toBe('go')
  })

  it('reports what a node still needs', () => {
    expect(missingInput(canvas(node('image')))).toBe('promptOrMedia')
    expect(missingInput(canvas(node('image', { op: { type: 'cutout' } })))).toBe('media')
    expect(missingInput(canvas(node('image', { op: { type: 'cutout' } }), [image('a.png')]))).toBeNull()
    expect(missingInput(canvas(node('audio', { model: 'cosyvoice' }), [text('hi')]))).toBe('media')
  })
})

describe('text into media prompts', () => {
  it('passes plain text to an image model and Markdown to a text node', () => {
    const md = text('# 橘猫与书店\n**清晨**的老街')
    expect(gatherInputs(canvas(node('image', { model: 'qwen-image-2.1' }), [md])).prompt).toBe('橘猫与书店\n清晨的老街')
    expect(gatherInputs(canvas(node('text'), [md])).prompt).toBe('# 橘猫与书店\n**清晨**的老街')
  })
})

describe('final cut', () => {
  it('tells the model about its draft without writing it in the prompt box, at the frame size it was given', async () => {
    const draft = video('draft.mp4', 0)
    const settings2 = settings('video', { mode: 'reference', finalOf: draft.id, size: [1344, 768], resolution: '720p' })
    const final = canvas(node('video', { model: 'minimax-h3', prompt: 'a boat', settings: settings2 }), [draft])
    const built = await buildGraph(final)
    const inputs = named(built.graph, 'prompt').inputs
    expect(String(inputs.prompt)).toMatch(/^a boat\n.+ is the approved rough cut of this very shot/)
    expect(inputs).toMatchObject({ width: 1344, height: 768 })
    expect(final.data.prompt).toBe('a boat')
  })
})
