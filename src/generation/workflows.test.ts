import { beforeEach, describe, expect, it, vi } from 'vitest'

import { expectWired, media, named } from '../__tests__/graph'
import { loadNamed, type PromptGraph } from '../platform/comfy/api'
import { MODELS } from './models'
import { SFX, SFX_MODELS, STEM_MODELS, STEMS } from '../audio/sfx'
import { SPEECH_GRAPHS } from '../audio/speech'
import { VACE, VACE_MODELS } from '../tools/video/subjectVace'
import { REF_GRAPH } from './generate'
import { editGraph, i2vGraph, t2iGraph, withCutout } from './workflows'
import { withTalking } from './talking'
import { editImage } from '../charstudio/edit'
import { createCharacter, useCreation } from '../charstudio/create'
import { completeViews } from '../library/subjectViews'
import { titleCardGraph, titleMotionGraph } from '../opening/opening'
import { layersGraph } from '../tools/image/layersGraph'

const queued: PromptGraph[] = []

vi.mock('../platform/comfy/queue', () => ({
  queuePrompt: async (graph: PromptGraph) => {
    queued.push(graph)
    return 'prompt'
  },
  waitForFiles: async () => ['/api/view?filename=out.png&subfolder=comfyreel&type=output'],
  interrupt: async () => {},
}))
vi.mock('../charstudio/parse', () => ({ parseProfile: async () => ({ attrs: {}, prompt: 'tall', name: 'Ann' }) }))
vi.mock('../library/library', async (load) => ({ ...(await load<object>()), addSubject: async () => 'subject' }))

const FILES = import.meta.glob<PromptGraph>('../../workflows/*.json', { eager: true, import: 'default' })
const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!./**/*.test.ts', '!./__tests__/**'], { eager: true, query: '?raw', import: 'default' })

const workflows = Object.fromEntries(Object.entries(FILES).map(([path, graph]) => [path.split('/').pop()!, graph]))
const code = Object.values(SOURCES).join('\n')
const referenced = [...new Set([...code.matchAll(/'([\w.-]+\.api\.json)'/g)].map((m) => m[1]))]
const inline: Record<string, PromptGraph> = { [VACE]: VACE_MODELS, [SFX]: SFX_MODELS, [STEMS]: STEM_MODELS, ...SPEECH_GRAPHS }

describe('workflow files', () => {
  it('every workflow named in code exists', () => {
    expect(referenced.filter((name) => !workflows[name])).toEqual([])
  })

  it('every workflow file is used by the code', () => {
    expect(Object.keys(workflows).filter((name) => !referenced.includes(name))).toEqual([])
  })

  it('every model graph is a workflow file or an inline graph', () => {
    expect(MODELS.flatMap((m) => m.graphs).filter((g) => !workflows[g] && !inline[g])).toEqual([])
  })

  it.each(Object.keys(workflows))('%s links only to its own nodes', (name) => {
    const graph = workflows[name]
    const save = Object.keys(graph).find((id) => /^Save|Preview|VHS_VideoCombine/.test(graph[id].class_type)) ?? Object.keys(graph)[0]
    expectWired({ graph, result: save })
  })

  it.each(Object.keys(SPEECH_GRAPHS))('speech graph %s links only to its own nodes', (name) => {
    const graph = SPEECH_GRAPHS[name]
    expectWired({ graph, result: Object.keys(graph).at(-1)! })
  })

  it.each(Object.keys(workflows))('%s names its save node and each name once', (name) => {
    const titles = Object.values(workflows[name]).flatMap((n) => (n._meta?.title?.startsWith('@') ? [n._meta.title] : []))
    expect(titles).toContain('@save')
    expect(titles.length).toBe(new Set(titles).size)
  })
})

const quoted = (list: string) => list.split(', ').map((s) => s.slice(1, -1))
const literal = [...code.matchAll(/loadNamed\((REF_GRAPH|'[\w.-]+\.api\.json'), ((?:'\w+'(?:, )?)+)\)/g)].map((m) => ({
  file: m[1] === 'REF_GRAPH' ? REF_GRAPH : m[1].slice(1, -1),
  names: quoted(m[2]),
}))
const takeIds = quoted(/const IDS = \[([^\]]+)\] as const/.exec(code)?.[1] ?? '')
const eitherFile = [...code.matchAll(/loadNamed\(\w+\.length \? '([\w.-]+\.api\.json)' : '([\w.-]+\.api\.json)', \.\.\.IDS\)/g)]
const calls = [...literal, ...eitherFile.flatMap((m) => [m[1], m[2]].map((file) => ({ file, names: takeIds })))]

describe('named nodes', () => {
  it('finds every loadNamed call in the code', () => {
    expect(literal.length + eitherFile.length).toBe((code.match(/loadNamed\(/g) ?? []).length)
    expect(takeIds.length).toBeGreaterThan(1)
  })

  it.each(calls.map((c) => [`${c.file} ${c.names.join(' ')}`, c] as const))('%s exist', (_, { file, names }) => {
    for (const name of names) expect(named(workflows[file], name).class_type).toBeTruthy()
  })

  it('names the workflow and the missing node', async () => {
    await expect(loadNamed('erase-lama.api.json', 'image', 'prompt')).rejects.toThrow('workflow erase-lama.api.json has no node titled @prompt')
  })
})

const IMAGE = media('a.png', 1024, 768)

describe('shared builders', () => {
  beforeEach(() => {
    queued.length = 0
  })

  it('wires a qwen edit with references and a sized latent', async () => {
    const built = await editGraph(IMAGE, 'swap', [media('b.png'), media('c.png')], [800, 600], 2)
    expectWired(built)
    expect(named(built.graph, 'prompt').inputs['images.image_3']).toEqual(['r1', 0])
    expect(named(built.graph, 'sampler').inputs.latent_image).toEqual(['l1', 0])
    expect(built.graph.l1.inputs).toMatchObject({ width: 800, height: 600, batch_size: 2 })
  })

  it('wires a qwen text to image', async () => {
    const built = await t2iGraph('a fox', [640, 480], 3)
    expectWired(built)
    expect(named(built.graph, 'latent').inputs).toMatchObject({ width: 640, height: 480, batch_size: 3 })
  })

  it('wires an H3 image to video with a last frame and talking audio', async () => {
    const built = await i2vGraph(IMAGE, media('z.png'), 'walk', [1344, 768], 6, true)
    await withTalking(built, media('line.wav'), [5, 15])
    expectWired(built)
    expect(named(built.graph, 'prompt').inputs.last_frame).toEqual(['last', 0])
    expect(named(built.graph, 'video').inputs.audio).toEqual(['tb', 0])
  })

  it('makes a talking clip exactly as long as its voice', async () => {
    const built = await i2vGraph(IMAGE, null, 'talk', [1344, 768], 5, true)
    await withTalking(built, media('voice.wav', 1280, 720, 5.18), [5, 15])
    expect(named(built.graph, 'seconds').inputs.value).toBeCloseTo(124 / 24)
    expect(built.graph.tc.inputs.length).toBe(124)
    expect(named(built.graph, 'video').inputs.images).toEqual(['tc', 0])
    expect(built.graph.tb.inputs.duration).toBeCloseTo(124 / 24)
  })

  it('splices the cutout nodes in front of the save node', async () => {
    const built = await editGraph(IMAGE, 'x')
    const decoded = named(built.graph, 'save').inputs.images
    await withCutout(built.graph, built.result)
    expectWired(built)
    expect(Object.values(built.graph).filter((n) => n.inputs.image === decoded)).toHaveLength(2)
  })

  it.each([
    ['title card', () => titleCardGraph(IMAGE, 'Hi', { content: 'neon', refs: [media('r.png')] })],
    ['title motion', () => titleMotionGraph(IMAGE, null, media('first.png'))],
    ['layers', () => layersGraph(IMAGE, 3, '')],
  ])('wires the %s graph', async (_, build) => {
    expectWired(await build())
  })

  it.each([
    ['character edit', () => editImage(IMAGE, 'smile', media('ref.png'), undefined, [768, 1024], true)],
    ['character from text', () => createCharacter({ prompt: 'a knight', fallback: 'k', description: '' })],
    ['character from image', () => createCharacter({ prompt: 'a knight', fallback: 'k', description: '', image: IMAGE })],
    ['subject views', () => completeViews(IMAGE)],
  ])('queues a wired %s graph', async (_, run) => {
    await run()
    expect(useCreation.getState().error).toBe('')
    expect(queued).toHaveLength(1)
    const save = Object.keys(queued[0]).find((id) => queued[0][id].class_type === 'SaveImage')!
    expectWired({ graph: queued[0], result: save })
  })
})
