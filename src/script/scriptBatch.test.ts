import { beforeEach, describe, expect, it } from 'vitest'

import { media, node } from '../__tests__/graph'
import { useReel, type NodeOf } from '../canvas/store'
import { assetRef, scriptFrom, shotKey } from './script'
import { clipPrompt, generateShotVideos, shotPrompt } from './scriptBatch'

const SCRIPT = 'script-1'

function setup(withFrame: boolean) {
  const script = scriptFrom({
    characters: [{ id: 'c1', name: '小明', description: 'a boy' }],
    scenes: [{ id: 's1', name: '老厨房', description: 'a kitchen' }],
    props: [{ id: 'p1', name: '红水壶', description: 'a kettle' }],
    shots: [{ duration: 5, plot: 'x', characters: ['c1'], scenes: ['s1'], props: ['p1'], image_prompt: 'A boy looks out of the window', video_prompt: 'He turns around' }],
  })
  const host = { ...node('script', { script }), id: SCRIPT } as NodeOf<'script'>
  const assets = ['c1', 's1', 'p1'].map((id, i) => ({
    ...node('image', { name: script[(['characters', 'scenes', 'props'] as const)[i]]![0].name, scriptRef: assetRef(SCRIPT, id), outputs: [media(`${id}.png`)] }),
    id,
  }))
  const shot = script.shots[0]
  const frame = { ...node('image', { name: 'Shot 1', scriptRef: `${SCRIPT}:shot${shotKey(shot)}`, outputs: [media('shot.png')] }), id: 'frame' }
  useReel.setState({ nodes: [host, ...assets, ...(withFrame ? [frame] : [])], edges: [] })
  return { host, shot }
}

const sources = (id: string) => useReel.getState().edges.filter((e) => e.target === id).map((e) => e.source).sort()

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('shot prompts', () => {
  it('names every linked asset image even when the prompt is in another language', () => {
    const { host, shot } = setup(false)
    const prompt = shotPrompt(host, shot)
    expect(prompt.match(/sp\.anchorLine/g)).toHaveLength(3)
    expect(prompt).toContain('sp.anchorSheets')
    expect(prompt.endsWith('A boy looks out of the window')).toBe(true)
  })
})

describe('shot videos', () => {
  it('starts from the shot image when there is one', () => {
    const { host, shot } = setup(true)
    expect(clipPrompt(host, shot)).toBe('He turns around')
    const [id] = generateShotVideos(host, [shotKey(shot)])
    const video = useReel.getState().nodes.find((n) => n.id === id)!
    expect(video.data.settings).toMatchObject({ mode: 'image' })
    expect(sources(id)).toEqual(['frame'])
  })

  it('uses the asset images as references without a shot image', () => {
    const { host, shot } = setup(false)
    expect(clipPrompt(host, shot).match(/sp\.anchorLine/g)).toHaveLength(3)
    const [id] = generateShotVideos(host, [shotKey(shot)])
    const video = useReel.getState().nodes.find((n) => n.id === id)!
    expect(video.data.settings).toMatchObject({ mode: 'reference' })
    expect(sources(id)).toEqual(['c1', 'p1', 's1'])
  })
})
