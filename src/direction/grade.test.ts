import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, classes, expectWired, node } from '../__tests__/graph'
import { nodeById, useReel } from '../canvas/store'
import { buildGraph } from '../generation/generate'
import { builtinPalette } from './direction'
import { hexToRgb, rgbToLab } from './color'
import { DEFAULT_GRADE, gradeColors, gradeOf, withPaletteGrade } from './grade'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

const glacier = builtinPalette('glacier')!

describe('palette grade', () => {
  it('defaults to half strength and turns off at 0 or without colours', () => {
    expect(gradeOf(glacier)).toBe(DEFAULT_GRADE)
    expect(gradeOf({ ...glacier, grade: 0 })).toBe(0)
    expect(gradeOf({ colors: ['red'] })).toBe(0)
    expect(gradeOf(undefined)).toBe(0)
  })

  it('grades the picture toward a swatch strip of the palette and keeps its alpha', async () => {
    const image = canvas(node('image', { prompt: 'a station', settings: { ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, direction: { palette: { ...glacier, grade: 0.7 } } } }))
    const built = await buildGraph(nodeById(image.id)!)
    expectWired(built)
    const { graph, result } = built
    expect(graph[result].inputs.images).toEqual(['pal_alpha', 0])
    expect(graph.pal_alpha.inputs).toEqual({ image: ['pal_grade', 0], alpha: ['pal_rgb', 1] })
    expect(graph.pal_grade.inputs).toMatchObject({ image_target: ['pal_rgb', 0], image_ref: ['pal_j4', 0], method: 'reinhard_lab', source_stats: 'per_frame', strength: 0.7 })
    expect(graph.pal_rgb.class_type).toBe('SplitImageWithAlpha')
    const fills = Object.values(graph).filter((n) => n.class_type === 'EmptyImage')
    expect(fills.map((n) => n.inputs.color)).toEqual(gradeColors(glacier.colors).map((c) => parseInt(c.slice(1), 16)))
    expect(fills.map((n) => n.inputs.width)).toEqual([184, 123, 92, 67, 46])
    expect(classes(graph).filter((c) => c === 'ImageStitch')).toHaveLength(4)
  })

  it('keeps calm palettes and pulls loud ones toward their mean hue so faces stay natural', () => {
    const calm = gradeColors(glacier.colors).map(hexToRgb)
    glacier.colors.map(hexToRgb).forEach((rgb, i) => rgb.forEach((v, k) => expect(Math.abs(calm[i][k] - v)).toBeLessThanOrEqual(1)))
    const loud = builtinPalette('neon-night')!.colors
    const tamed = gradeColors(loud).map((c) => rgbToLab(hexToRgb(c)))
    const range = (labs: number[][], k: number) => Math.max(...labs.map((l) => l[k])) - Math.min(...labs.map((l) => l[k]))
    const before = loud.map((c) => rgbToLab(hexToRgb(c)))
    expect(range(tamed, 1)).toBeLessThan(range(before, 1) / 3)
    tamed.forEach((l, i) => expect(Math.abs(l[0] - before[i][0])).toBeLessThan(3))
  })

  it('grades every video frame with one shared transform and keeps the sound', async () => {
    const settings = { ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, duration: 5, mode: 'text' as const, direction: { palette: glacier } }
    const video = canvas(node('video', { prompt: 'a street', settings }))
    const built = await buildGraph(nodeById(video.id)!)
    expectWired(built)
    const create = Object.values(built.graph).find((n) => n.class_type === 'CreateVideo')!
    expect(create.inputs.images).toEqual(['pal_grade', 0])
    expect(Array.isArray(create.inputs.audio)).toBe(true)
    expect(built.graph.pal_grade.inputs).toMatchObject({ source_stats: 'uniform', strength: DEFAULT_GRADE })
  })

  it('leaves graphs alone when the grade is off or there is nothing to grade', async () => {
    const off = canvas(node('image', { prompt: 'a station', settings: { ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, direction: { palette: { ...glacier, grade: 0 } } } }))
    expect(classes((await buildGraph(nodeById(off.id)!)).graph)).not.toContain('ColorTransfer')
    const audio = { graph: { a: { class_type: 'SaveAudio', inputs: { audio: ['b', 0] } } }, result: 'a' }
    expect(withPaletteGrade(audio as never, glacier).graph).toEqual(audio.graph)
    const chain = { graph: {}, result: '', chain: { kind: 'long', steps: 2, data: null } }
    expect(withPaletteGrade(chain, glacier)).toBe(chain)
  })
})
