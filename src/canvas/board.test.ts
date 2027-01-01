import { beforeEach, describe, expect, it, vi } from 'vitest'

import { media, node } from '../__tests__/graph'
import { t } from '../platform/i18n'
import { cellAspect, clearGroup, liveOrder, makeBoard, ORIGINAL, setRatio, slotAt, stitch } from './board'
import { useReel, type ReelNode } from './store'

const sizes: Record<string, [number, number]> = { [media('a')]: [1080, 1177], [media('b')]: [736, 414] }
vi.mock('../platform/media', async (original) => ({
  ...(await original<typeof import('../platform/media')>()),
  loadImage: async (src: string) => ({ src, naturalWidth: sizes[src][0], naturalHeight: sizes[src][1] }),
  uploadCanvas: async () => 'stitched.png',
}))

const group = (name: string): ReelNode => ({ ...node('group', { name }), id: 'g', position: { x: 0, y: 0 }, style: { width: 800, height: 400 } })
const cell = (i: number): ReelNode => ({ ...node('image', { outputs: [media(`c${i}`)] }), id: `c${i}`, parentId: 'g', position: { x: i * 700, y: 0 } })
const name = () => useReel.getState().nodes.find((n) => n.id === 'g')!.data.name

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('storyboard group names', () => {
  it('keeps a name the user gave and counts cells in a default one', () => {
    useReel.setState({ nodes: [group('My shots'), cell(0), cell(1)], edges: [] })
    makeBoard('g')
    expect(name()).toBe('My shots')
    useReel.setState({ nodes: [group(`${t('node.group')} 3`), cell(0), cell(1), cell(2)], edges: [] })
    makeBoard('g')
    expect(name()).toBe(t('board.name', 3))
    clearGroup('g')
    expect(name()).toBe(t('board.name', 0))
  })
})

describe('live order while dragging a cell', () => {
  it('moves the other cells to make room at the slot under the dragged cell', () => {
    useReel.setState({ nodes: [group('g'), cell(0), cell(1), cell(2)], edges: [] })
    makeBoard('g')
    const nodes = useReel.getState().nodes.map((n) => (n.id === 'c2' ? { ...n, dragging: true, position: { ...slotAt(0, 2, 16 / 9) } } : n))
    const live = liveOrder(nodes, 'g')!
    expect(live.cell).toBe('c2')
    expect(live.at).toEqual({ x: slotAt(0, 2, 16 / 9).x, y: slotAt(0, 2, 16 / 9).y })
    const at = (id: string) => live.nodes.find((n) => n.id === id)!.position
    expect(at('c0')).toEqual({ x: slotAt(1, 2, 16 / 9).x, y: slotAt(1, 2, 16 / 9).y })
    expect(at('c1')).toEqual({ x: slotAt(2, 2, 16 / 9).x, y: slotAt(2, 2, 16 / 9).y })
  })

  it('makes room for a loose picture dragged over the group, and ignores one outside it', () => {
    useReel.setState({ nodes: [group('g'), cell(0), cell(1)], edges: [] })
    makeBoard('g')
    const loose = (x: number, y: number): ReelNode => ({ ...node('image', { outputs: [media('z')] }), id: 'z', position: { x, y }, dragging: true })
    const live = liveOrder([...useReel.getState().nodes, loose(slotAt(0, 2, 16 / 9).x, slotAt(0, 2, 16 / 9).y)], 'g')!
    expect(live.cell).toBe('z')
    expect(live.nodes.find((n) => n.id === 'c0')!.position).toEqual({ x: slotAt(1, 2, 16 / 9).x, y: slotAt(1, 2, 16 / 9).y })
    expect(liveOrder([...useReel.getState().nodes, loose(5000, 5000)], 'g')).toBeNull()
  })
})

describe('original ratio', () => {
  const board = { cols: 2, rows: 2, ratio: ORIGINAL }
  const shaped = (...aspects: (number | undefined)[]) => aspects.map((aspect, i): ReelNode => ({ ...cell(i), ...node('image', { aspect }), id: `c${i}` }))

  it('shapes the cells after the member pictures', () => {
    expect(cellAspect(board, shaped(0.65, 0.65))).toBeCloseTo(0.65)
    expect(cellAspect(board, shaped(0.5, 2, undefined))).toBeCloseTo(1)
    expect(cellAspect(board, shaped(5))).toBeCloseTo(21 / 9)
    expect(cellAspect(board, shaped(0.1))).toBeCloseTo(9 / 21)
    expect(cellAspect(board, shaped(undefined))).toBeCloseTo(16 / 9)
    expect(cellAspect({ ...board, ratio: '1:1' }, shaped(0.65))).toBe(1)
  })

  it('leaves the generation ratio of the members alone until a fixed ratio is chosen', () => {
    useReel.setState({ nodes: [group('g'), ...shaped(0.65, 0.65)], edges: [] })
    makeBoard('g')
    const cells = () => useReel.getState().nodes.filter((n) => n.parentId === 'g')
    setRatio('g', '3:4')
    setRatio('g', ORIGINAL)
    expect(cells().map((n) => n.data.settings)).toMatchObject([{ ratio: '3:4' }, { ratio: '3:4' }])
    expect(cells().map((n) => n.className)).toEqual(['cr-cell is-fit', 'cr-cell is-fit'])
    expect(Number(cells()[0].style!.width) / Number(cells()[0].style!.height)).toBeCloseTo(0.65, 1)
    setRatio('g', '1:1')
    expect(cells().map((n) => n.data.settings)).toMatchObject([{ ratio: '1:1' }, { ratio: '1:1' }])
    expect(cells()[0].className).toBe('cr-cell')
  })

  it('stitches the pictures edge to edge, skips an empty cell and numbers the ones drawn', async () => {
    const drawn: unknown[][] = []
    const numbers: string[] = []
    const g = {
      save() {}, restore() {}, scale() {}, strokeText() {},
      fillText: (text: string) => numbers.push(text),
      drawImage: (img: HTMLImageElement, ...box: number[]) => drawn.push([img.src, ...box]),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as unknown as CanvasRenderingContext2D)
    const member = (i: number, outputs: string[]): ReelNode => ({ ...node('image', { outputs }), id: `c${i}`, parentId: 'g', position: { x: i * 700, y: 0 } })
    const sheet = { ...node('group', { name: 'g', board: { cols: 2, rows: 2, ratio: ORIGINAL, numbers: true } }), id: 'g' }
    useReel.setState({ nodes: [sheet, member(0, [media('a')]), member(1, []), member(2, [media('b')])], edges: [] })
    await stitch('g', '2k')
    expect(drawn).toEqual([[media('a'), 0, 0, 697, 760], [media('b'), 697, 0, 1351, 760]])
    expect(numbers).toEqual(['01', '02'])
  })
})
