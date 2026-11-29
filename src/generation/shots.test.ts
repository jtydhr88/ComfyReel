import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, media, named, node } from '../__tests__/graph'
import { useReel } from '../canvas/store'
import { buildGraph } from './generate'
import { defaultSettings } from './settings'
import { activeShots, parseShots, shotPrompt, shotsProblem, shotsTotal } from './shots'
import { moveItem, starterShots } from './ui/Shots'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const image = (name: string) => node('image', { name, outputs: [media(name)] })

const three = [{ prompt: '低机位，脚跳起', duration: 2 }, { prompt: '切到卧室，镜头推近', duration: 3 }, { prompt: '侧面看表', duration: 3 }]

describe('multi-shot prompt', () => {
  it('states the shot count and each time range in the language of the shots', () => {
    expect(shotPrompt('一条手表广告', three)).toBe([
      '一条手表广告',
      '整条视频共 3 个镜头，按下面的顺序和时间段拍，镜头之间硬切，每个镜头只占自己的时间段：',
      '镜头1（0–2 秒）：低机位，脚跳起',
      '镜头2（2–5 秒）：切到卧室，镜头推近',
      '镜头3（5–8 秒）：侧面看表',
    ].join('\n'))
    const en = shotPrompt('', [{ prompt: 'wide street', duration: 2.5 }, { prompt: 'close-up', duration: 2.5 }])
    expect(en).toContain('The video is 2 shots in this order')
    expect(en).toContain('Shot 2 (2.5–5 s): close-up')
  })

  it('applies only with two filled shots in text, image and reference modes', () => {
    expect(activeShots(three, 'text')).toHaveLength(3)
    expect(activeShots(three, 'reference')).toHaveLength(3)
    expect(activeShots(three, 'frames')).toEqual([])
    expect(activeShots([three[0], { prompt: ' ', duration: 2 }], 'text')).toEqual([])
    expect(shotsTotal(three)).toBe(8)
  })

  it('reports shots that do not fit', () => {
    expect(shotsProblem(three, 15)).toBeNull()
    expect(shotsProblem(three, 6)).toBe('multishot.tooLong')
    expect(shotsProblem([three[0], { prompt: '', duration: 2 }], 15)).toBe('multishot.empty')
    expect(shotsProblem([three[0], { prompt: 'x', duration: 0.5 }], 15)).toBeTruthy()
  })

  it('validates agent shot lists with clear errors', () => {
    expect(parseShots(three, 15)).toEqual(three)
    expect(parseShots(null, 15)).toBeUndefined()
    expect(parseShots([], 15)).toBeUndefined()
    expect(() => parseShots('two shots', 15)).toThrow('shots must be a list')
    expect(() => parseShots([three[0]], 15)).toThrow('at least 2 shots')
    expect(() => parseShots([three[0], { duration: 2 }], 15)).toThrow('shot 2 needs a prompt')
    expect(() => parseShots([three[0], { prompt: 'x', duration: 'long' }], 15)).toThrow('shot 2 needs a duration')
    expect(() => parseShots(three, 6)).toThrow('multishot.tooLong')
  })
})

describe('multi-shot graphs', () => {
  it('writes the shots into the H3 prompt and sets the length to their total', async () => {
    const settings = { ...defaultSettings('video'), mode: 'text' as const, duration: 5, shots: three }
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', prompt: '一条手表广告', settings })))
    expect(named(built.graph, 'seconds').inputs.value).toBe(8)
    expect(String(named(built.graph, 'prompt').inputs.prompt)).toContain('镜头3（5–8 秒）：侧面看表')
  })

  it('keeps the shots with a first frame', async () => {
    const settings = { ...defaultSettings('video'), mode: 'image' as const, shots: three }
    const built = await buildGraph(canvas(node('video', { model: 'minimax-h3', settings }), [image('a.png')]))
    expect(String(named(built.graph, 'prompt').inputs.prompt)).toContain('镜头1（0–2 秒）')
  })

  it('refuses shots longer than the model', async () => {
    const settings = { ...defaultSettings('video'), mode: 'text' as const, shots: [...three, { prompt: 'end', duration: 9 }] }
    await expect(buildGraph(canvas(node('video', { model: 'minimax-h3', prompt: 'ad', settings })))).rejects.toThrow('multishot.tooLong')
  })
})

describe('shot editor helpers', () => {
  it('splits the current length into two starter shots', () => {
    expect(starterShots(5)).toEqual([{ prompt: '', duration: 2.5 }, { prompt: '', duration: 2.5 }])
    expect(starterShots(1)).toEqual([{ prompt: '', duration: 1 }, { prompt: '', duration: 1 }])
  })

  it('moves an item and ignores moves past the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
  })
})
