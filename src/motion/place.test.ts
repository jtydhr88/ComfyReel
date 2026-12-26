import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { duplicateNode } from '../canvas/commands'
import { isMotion, useReel } from '../canvas/store'
import { inputKey, missingInput } from '../generation/generate'
import { filmBuilt, motionNode, type ReelPayload } from './film'
import { placeFilm, readFilm } from './place'

vi.mock('../library/library', async (original) => ({ ...(await original<object>()), recordHistory: () => {} }))

const params = (title: string) => JSON.stringify({ title: { type: 'string', default: title } })

const payload = (title: string, more: Partial<ReelPayload> = {}): ReelPayload => ({
  film: 'name', title: 'Name', output: '3', duration: 4, fps: 30, width: 1920, height: 1080, transparent: false,
  workflow: { 1: { class_type: 'C2V_CompositionParams', inputs: { params: params(title) } }, 3: { class_type: 'C2V_RenderComposition', inputs: { composition: ['1', 0], shot: ['2', 0] } } },
  fields: [{ type: 'string', label: 'Title', value: title, node: '1', input: 'params', path: ['title', 'default'] }],
  media: [], video: { filename: `${title}.mp4`, subfolder: '', type: 'output' }, ...more,
})

const KEY = 'cio_1_params_title_default'
const type = (id: string, value: string) => useReel.getState().patch(id, { film: { ...motionNode(id)!.data.film!, values: { [KEY]: value } } })
const titleOf = async (id: string) => JSON.parse(String((await filmBuilt(motionNode(id)!)).graph[1].inputs.params)).title.default

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('a film handed over by the agent', () => {
  it('makes a node that shows the finished render, and later versions go to the same node', () => {
    const { node: id } = placeFilm({ film: payload('One') })
    expect(motionNode(id)!.data.outputs).toEqual(['/api/view?filename=One.mp4&subfolder=&type=output'])
    expect(inputKey(motionNode(id)!)).toBe(motionNode(id)!.data.genKey)
    expect(placeFilm({ film: payload('Two') }).node).toBe(id)
    expect(motionNode(id)!.data.outputs).toHaveLength(2)
    expect(useReel.getState().nodes).toHaveLength(1)
  })

  it('keeps what the user set, says so, and leaves the last result up until the node runs', async () => {
    const { node: id } = placeFilm({ film: payload('One') })
    type(id, 'Mine')
    const told = placeFilm({ film: payload('One', { video: { filename: 'new.mp4', subfolder: '', type: 'output' } }) })
    expect(told).toMatchObject({ kept_from_the_node: { Title: 'Mine' }, next: expect.stringContaining('run_nodes') })
    expect(motionNode(id)!.data.outputs).toEqual(['/api/view?filename=One.mp4&subfolder=&type=output'])
    expect(await titleOf(id)).toBe('Mine')
  })

  it('takes a value the agent changed itself and names one that is gone', async () => {
    const { node: id } = placeFilm({ film: payload('One') })
    type(id, 'Mine')
    expect(placeFilm({ film: payload('Asked for') })).not.toHaveProperty('kept_from_the_node')
    expect(await titleOf(id)).toBe('Asked for')
    type(id, 'Mine')
    expect(placeFilm({ film: payload('x', { fields: [] }) })).toMatchObject({ gone_from_the_node: { Title: 'Mine' } })
  })

  it('is read with the values and files the user has on its node', () => {
    const other = node('image', { outputs: ['/api/view?filename=b.png&subfolder=x&type=input'] })
    canvas(node('image', { outputs: ['/api/view?filename=a.png&subfolder=&type=input'] }), [other])
    const film = payload('One', { media: [{ node: '2', input: 'src', kind: 'image', label: 'Photo', value: 'a.png [input]' }] })
    film.workflow[2] = { class_type: 'C2V_ImageLayer', inputs: { src: 'a.png [input]' } }
    const { node: id } = placeFilm({ film })
    type(id, 'Mine')
    useReel.setState({ edges: [] })
    useReel.getState().link(other.id, id)
    expect(readFilm({ film: 'name' })).toEqual({ values: [
      { node: '2', input: 'src', value: 'x/b.png [input]' },
      { node: '1', input: 'params', path: ['title', 'default'], value: 'Mine' },
    ] })
    expect(readFilm({ film: 'other' })).toEqual({ values: null })
  })

  it('takes over what the agent read there, also a value put back on request, and keeps what it did not read', async () => {
    const { node: id } = placeFilm({ film: payload('One') })
    type(id, 'Mine')
    readFilm({ film: 'name' })
    expect(placeFilm({ film: payload('One') })).not.toHaveProperty('kept_from_the_node')
    expect(await titleOf(id)).toBe('One')
    type(id, 'Later')
    expect(placeFilm({ film: payload('One') })).toMatchObject({ kept_from_the_node: { Title: 'Later' } })
  })

  it('leaves a copy of the node alone', () => {
    const { node: id } = placeFilm({ film: payload('One') })
    duplicateNode(motionNode(id)!)
    placeFilm({ film: payload('Two') })
    const copy = useReel.getState().nodes.filter(isMotion).find((n) => n.id !== id)!
    expect(copy.data.film!.io.inputs[0].default).toBe('One')
    expect(copy.data.outputs).toHaveLength(1)
  })

  it('lands in the empty node its chat was asked from', () => {
    const empty = canvas(node('video', { op: { type: 'film' }, asking: 'chat-1' }))
    expect(missingInput(empty)).toBe('prompt')
    expect(placeFilm({ film: payload('One'), chat: 'chat-1' }).node).toBe(empty.id)
    expect(placeFilm({ film: payload('Two', { film: 'other' }), chat: 'chat-1' }).node).not.toBe(empty.id)
  })

  it('links the nodes whose files the film reads', async () => {
    const shot = canvas(node('video', { outputs: ['/api/view?filename=shot.mp4&subfolder=a&type=output'] }))
    const film = payload('One', { media: [{ node: '2', input: 'src', kind: 'video', label: 'Shot', value: 'a/shot.mp4 [output]' }] })
    film.workflow[2] = { class_type: 'C2V_VideoLayer', inputs: { src: 'a/shot.mp4 [output]' } }
    const placed = placeFilm({ film })
    expect(placed).toMatchObject({ linked_from: [shot.id] })
    useReel.getState().patch(shot.id, { outputs: ['/api/view?filename=retake.mp4&subfolder=a&type=output'] })
    expect((await filmBuilt(motionNode(placed.node)!)).graph[2].inputs.src).toBe('a/retake.mp4 [output]')
  })
})

describe('the place of a new film', () => {
  const shot = (x: number, y: number) => ({
    ...node('video', { outputs: [`/api/view?filename=${x}-${y}.mp4&type=output`] }), id: `v-${x}-${y}`, position: { x, y }, measured: { width: 622, height: 350 },
  })
  const long = payload('One', {
    width: 1080, height: 1920,
    fields: Array.from({ length: 12 }, (_, i) => ({ type: 'color', label: `Colour ${i}`, value: '#fff', node: '1', input: 'params', path: [`c${i}`, 'default'] })),
  })
  const covered = (id: string, height: number) => {
    const { nodes } = useReel.getState()
    const { position: p } = nodes.find((n) => n.id === id)!
    return nodes.filter((n) => n.id !== id && p.x < n.position.x + 622 && p.x + 380 > n.position.x && p.y < n.position.y + 350 && p.y + height > n.position.y).map((n) => n.id)
  }
  const shots = () => [shot(-300, -800), shot(400, -800), shot(-300, 500), shot(400, 500)]
  const HEIGHT = 676 + 12 * 40 + 107

  it('has room for its picture and its whole form', () => {
    useReel.setState({ nodes: shots() })
    expect(covered(placeFilm({ film: long }).node, HEIGHT)).toEqual([])
  })

  it('moves off the shots an empty node grows over', () => {
    const empty = { ...node('video', { op: { type: 'film' }, asking: 'chat-1' }), position: { x: 0, y: 200 }, measured: { width: 380, height: 59 } }
    useReel.setState({ nodes: [...shots(), empty] })
    expect(placeFilm({ film: long, chat: 'chat-1' }).node).toBe(empty.id)
    expect(covered(empty.id, HEIGHT)).toEqual([])
  })
})

describe('names from a script', () => {
  it('follow the script, and count as set by the user', async () => {
    const cast = (...names: string[]) => names.map((name, i) => ({ id: `c${i}`, name, description: '' }))
    const script = canvas(node('script', { script: { title: 'Echo', style: '', characters: cast('Gu', 'Lin'), scenes: [], shots: [] } }))
    const { node: id } = placeFilm({ film: payload('One') })
    useReel.getState().link(script.id, id)
    useReel.getState().patch(id, { taken: { [KEY]: { node: script.id, part: 'cast' } } })
    expect(await titleOf(id)).toBe('Gu\nLin')
    useReel.getState().patch(script.id, { script: { ...script.data.script!, characters: cast('Chen') } })
    expect(await titleOf(id)).toBe('Chen')
    expect(placeFilm({ film: payload('One') })).toMatchObject({ kept_from_the_node: { Title: 'Chen' } })
  })
})
