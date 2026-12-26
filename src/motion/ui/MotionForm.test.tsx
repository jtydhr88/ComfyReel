import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'

import type { FilmField } from '../../actionkit/film'
import { useReel, type MotionNode } from '../../canvas/store'
import { motionNode, type ReelPayload } from '../film'
import { placeFilm } from '../place'
import { MotionForm } from './MotionForm'

vi.mock('../../library/library', async (original) => ({ ...(await original<object>()), recordHistory: () => {} }))

const field = (name: string, more: Partial<FilmField>): FilmField => ({ type: 'string', label: name, value: name, node: '1', input: 'params', path: [name, 'default'], ...more })

const payload = {
  film: 'name', title: 'Name', output: '3', duration: 4, fps: 30, width: 1920, height: 1080, transparent: false, media: [], video: null,
  workflow: { 1: { class_type: 'C2V_CompositionParams', inputs: { params: '{}' } }, 3: { class_type: 'C2V_RenderComposition', inputs: { composition: ['1', 0] } } },
  fields: [
    field('ground', { part: 'Opening' }), field('speed', { type: 'number', value: 5, min: 2, max: 10, step: 0.5 }),
    field('ink', { part: 'Ending' }), field('font', { part: 'Opening', value: 'bold', options: ['bold', 'serif'] }),
  ],
} as ReelPayload

const Form = ({ id }: { id: string }) => <MotionForm node={useReel((s) => s.nodes.find((n) => n.id === id)) as MotionNode} />

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  useReel.setState({ nodes: [], edges: [] })
})

async function form() {
  const { node: id } = placeFilm({ film: payload })
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<Form id={id} />))
  return { id, host, close: () => act(() => root.unmount()) }
}

it('groups the rows of a film under the names of its parts, each named once', async () => {
  const { host, close } = await form()
  const labels = (el: Element) => [...el.querySelectorAll('.ak-param-label')].map((x) => x.textContent)
  expect([...host.querySelectorAll('.ak-part')].map((s) => [s.querySelector('.ak-part-name')!.textContent, labels(s)])).toEqual([['Opening', ['ground', 'font']], ['Ending', ['ink']]])
  expect(host.querySelectorAll('.ak-part-name')).toHaveLength(2)
  expect(labels(host)[0]).toBe('speed')
  expect([...host.querySelectorAll('select option')].map((o) => o.textContent)).toEqual(['bold', 'serif'])
  expect(host.querySelector('input[type=range]')).toMatchObject({ min: '2', max: '10' })
  close()
})

it('keeps a typed number within its limits', async () => {
  const { id, host, close } = await form()
  const input = host.querySelector<HTMLInputElement>('input[type=number]')!
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const speed = () => motionNode(id)!.data.film!.values.cio_1_params_speed_default
  await type('99')
  expect([speed(), input.value]).toEqual([10, '10'])
  await type('1')
  expect([speed(), input.value]).toEqual([2, '1'])
  await type('7.5')
  expect(speed()).toBe(7.5)
  close()
})
