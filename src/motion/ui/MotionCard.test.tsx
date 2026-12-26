import { ReactFlowProvider } from '@xyflow/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'

import { useReel, type MotionNode } from '../../canvas/store'
import { motionNode, type ReelPayload } from '../film'
import { placeFilm } from '../place'
import { useMotion } from '../store'
import { MotionCard } from './MotionCard'

vi.mock('../../library/library', async (original) => ({ ...(await original<object>()), recordHistory: () => {} }))

const checks = vi.hoisted(() => ({ list: [] as object[] }))

vi.mock('../../platform/comfy/api', async (original) => ({
  ...(await original<object>()),
  api: async () => Response.json({ id: 'c1', duration: 4, issues: [], poster: { t: 1 }, checks: checks.list }),
}))

const TITLE = 'cio_1_params_title_default'

const payload = {
  film: 'name', title: 'Name', output: '3', duration: 4, fps: 30, width: 1920, height: 1080, transparent: false, poster: { t: 1 },
  workflow: { 1: { class_type: 'C2V_CompositionParams', inputs: { params: '{"title":{"default":"One"}}' } }, 3: { class_type: 'C2V_RenderComposition', inputs: { composition: ['1', 0] } } },
  fields: [{ type: 'string', label: 'Title', value: 'One', node: '1', input: 'params', path: ['title', 'default'] }],
  media: [], video: null, findings: [{ level: 'warning', t: 3, where: 'captions', problem: 'no caption on screen', fix: '' }],
} as ReelPayload

const Card = ({ id }: { id: string }) => <MotionCard node={useReel((s) => s.nodes.find((n) => n.id === id)) as MotionNode} />

async function shown(values: Record<string, string>) {
  const { node: id } = placeFilm({ film: payload })
  useReel.getState().patch(id, { film: { ...motionNode(id)!.data.film!, values } })
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<ReactFlowProvider><Card id={id} /></ReactFlowProvider>))
  await vi.waitFor(() => act(async () => expect(host.querySelector('.cr-motion-picture img')).not.toBeNull()))
  const seen = { text: host.textContent, broken: host.querySelector('.cr-motion-broken') !== null }
  act(() => root.unmount())
  return seen
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  useReel.setState({ nodes: [], edges: [] })
  useMotion.setState({ installed: true })
})

it('keeps the notes the agent worked with away from the user', async () => {
  checks.list = [{ level: 'warning', t: 0, where: 'first frame', problem: 'nothing is on screen in the first frame', fix: '' }]
  for (const values of [{}, { [TITLE]: 'Mine' }]) {
    const { text, broken } = await shown(values as Record<string, string>)
    expect(broken).toBe(false)
    expect(text).not.toMatch(/caption|first frame/)
  }
})

it('says when the film cannot use what the user filled in', async () => {
  checks.list = [{ level: 'error', t: null, where: 'params', problem: 'ink must be a colour', fix: '' }]
  expect((await shown({})).broken).toBe(false)
  const { text, broken } = await shown({ [TITLE]: 'Mine' })
  expect(broken).toBe(true)
  expect(text).not.toContain('ink must be')
})
