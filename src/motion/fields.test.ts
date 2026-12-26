import { beforeEach, describe, expect, it, vi } from 'vitest'

import { node } from '../__tests__/graph'
import { describe as described } from '../agent/command'
import updateNode from '../agent/commands/update_node'
import { buildRequest } from '../agent/modes'
import { upstream, useReel } from '../canvas/store'
import { motionNode, type ReelPayload } from './film'
import { placeFilm } from './place'

vi.mock('../library/library', async (original) => ({ ...(await original<object>()), recordHistory: () => {} }))

const field = (name: string, type: string, label: string, value: unknown) => ({ type, label, value, node: '1', input: 'params', path: [name, 'default'] })

const FIELDS = [field('who', 'string', 'Name', 'Ann'), field('size', 'number', 'Size', 3), field('ground', 'color', 'Ground', '#111111'), field('plate', 'color', 'Ground', '#222222')]

const payload: ReelPayload = {
  film: 'lower-third', title: 'Lower third', output: '3', duration: 4, fps: 30, width: 1920, height: 1080, transparent: false, media: [],
  workflow: {
    1: { class_type: 'C2V_CompositionParams', inputs: { params: JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f.path[0], { type: f.type, default: f.value }]))) } },
    3: { class_type: 'C2V_RenderComposition', inputs: { composition: ['1', 0] } },
  },
  fields: FIELDS, video: { filename: 'one.mp4', subfolder: '', type: 'output' },
}

const PLATE = 'cio_1_params_plate_default'
const set = (id: string, params: object) => updateNode({ id, params })

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('the fields of a Motion node in the chat', () => {
  it('are read with their values on the node, and the changed ones go with every request', () => {
    const { node: id } = placeFilm({ film: payload })
    expect(buildRequest([]).context).not.toContain('Lower third')
    expect(described(motionNode(id)!)).toMatchObject({ film: 'lower-third', fields: { Name: 'Ann', Size: 3, [PLATE]: '#222222' }, set_on_node: undefined, needs_render: undefined })
    set(id, { Name: 'Bea', [PLATE]: '#333333' })
    expect(described(motionNode(id)!)).toMatchObject({ fields: { Name: 'Bea', [PLATE]: '#333333' }, set_on_node: ['Name', PLATE], needs_render: true })
    expect(buildRequest([]).context).toContain(`"Lower third" (${id}, film lower-third): {"Name":"Bea","${PLATE}":"#333333"}`)
  })

  it('go back to the value of the film with null', () => {
    const { node: id } = placeFilm({ film: payload })
    set(id, { Name: 'Bea', Size: 5 })
    expect(set(id, { name: null })).toMatchObject({ fields: { Name: 'Ann', Size: 5 }, set_on_node: ['Size'] })
    expect(set(id, { Size: null })).toMatchObject({ needs_render: undefined })
  })

  it('have the names of their sections, and are set and reported by the same names', () => {
    const part = (name: string, label: string, value: string, of: string) => ({ ...field(name, 'color', label, value), part: of })
    const fields = [part('a', 'Ground', '#111111', 'Opening'), part('b', 'Ground', '#222222', 'Ending'), part('c', 'Ink', '#333333', 'Ending')]
    const { node: id } = placeFilm({ film: { ...payload, fields } })
    const now = { 'Opening · Ground': '#111111', 'Ending · Ground': '#444444', 'Ending · Ink': '#555555' }
    set(id, { 'Ending · Ground': '#444444', 'Ending · Ink': '#555555' })
    expect(described(motionNode(id)!)).toMatchObject({ fields: now, set_on_node: ['Ending · Ground', 'Ending · Ink'] })
    expect(set(id, { 'Ending · Ink': null })).toMatchObject({ fields: { 'Ending · Ink': '#333333' }, set_on_node: ['Ending · Ground'] })
  })

  it('refuse a field the film has not, an ambiguous label and a wrong value', () => {
    const { node: id } = placeFilm({ film: payload })
    expect(() => set(id, { Title: 'x' })).toThrow('its fields: Name, Size')
    expect(() => set(id, { Ground: '#000000' })).toThrow(PLATE)
    expect(() => set(id, { Size: 'big' })).toThrow('Size takes FLOAT')
  })

  it('follow a character of a script, linked into the node, until they are given words of their own', () => {
    const { node: id } = placeFilm({ film: payload })
    const script = node('script', { text: '# Characters\n## Mei\nA baker\n## Bo\nA courier' })
    useReel.setState({ nodes: [...useReel.getState().nodes, script] })
    const mei = { node: script.id, part: 'name:Mei' }
    expect(updateNode({ id, follow: { Name: mei } })).toMatchObject({ fields: { Name: 'Mei' }, follows: { Name: mei }, needs_render: true })
    expect(upstream(id).map((n) => n.id)).toEqual([script.id])
    expect(updateNode({ id, follow: { Name: null } })).toMatchObject({ fields: { Name: 'Mei' }, follows: undefined })
    updateNode({ id, follow: { Name: mei } })
    expect(set(id, { Name: 'Ann' })).toMatchObject({ fields: { Name: 'Ann' }, follows: undefined })
    expect(() => updateNode({ id, follow: { Name: { node: script.id, part: 'name:Al' } } })).toThrow('its parts: cast, name:Mei, name:Bo')
    expect(() => updateNode({ id, follow: { Size: mei } })).toThrow('not a text field')
  })

  it('take the new name of a character renamed in the shot table', () => {
    const { node: id } = placeFilm({ film: payload })
    const table = (name: string) => ({ script: { title: '', style: '', characters: [{ id: 'mei', name, description: '' }], scenes: [], shots: [] } })
    const script = node('script', table('Mei'))
    useReel.setState({ nodes: [...useReel.getState().nodes, script] })
    updateNode({ id, follow: { Name: { node: script.id, part: 'name:Mei' } } })
    useReel.getState().patch(script.id, table('May'))
    expect(described(motionNode(id)!)).toMatchObject({ fields: { Name: 'May' }, needs_render: true })
  })
})
