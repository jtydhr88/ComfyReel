import { beforeEach, describe, expect, it, vi } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { describe as told } from '../agent/command'
import { placeUploads } from '../canvas/paste'
import { isMotion, useReel } from '../canvas/store'
import { filmFileKind } from './files'
import { filmBuilt, motionNode, type ReelPayload } from './film'
import { placeFilm } from './place'
import { useMotion } from './store'

vi.mock('../library/library', async (original) => ({ ...(await original<object>()), recordHistory: () => {} }))
vi.mock('../platform/comfy/api', async (original) => ({
  ...(await original<object>()),
  uploadFile: async (_: File, name: string) => `/api/view?filename=${name}&subfolder=comfyreel&type=input`,
}))

const glb = (name = 'robot.glb') => new File(['glTF'], name)
const lottie = new File([JSON.stringify({ v: '5.7', fr: 30, layers: [{}] })], 'tick.json', { type: 'application/json' })
const settings = new File(['{"a":1}'], 'settings.json', { type: 'application/json' })
const at = { x: 0, y: 0 }

const payload = {
  film: 'wave', title: 'Wave', output: '3', duration: 4, fps: 30, width: 1920, height: 1080, transparent: false, video: null, fields: [],
  workflow: { 2: { class_type: 'C2V_Model3D', inputs: { src: 'comfyreel/robot.glb [input]' } }, 3: { class_type: 'C2V_RenderComposition', inputs: { composition: ['2', 0] } } },
  media: [{ node: '2', input: 'src', kind: 'model', label: 'Robot', value: 'comfyreel/robot.glb [input]' }],
} as ReelPayload

const modelOf = async (id: string) => (await filmBuilt(motionNode(id)!)).graph[2].inputs.src

beforeEach(() => {
  useReel.setState({ nodes: [], edges: [] })
  useMotion.setState({ installed: true })
})

describe('models and Lottie files for films', () => {
  it('are told apart from other files', async () => {
    expect(await Promise.all([glb(), lottie, settings, new File([''], 'a.zip')].map(filmFileKind))).toEqual(['model', 'lottie', null, null])
    useMotion.setState({ installed: false })
    expect(await filmFileKind(glb())).toBeNull()
  })

  it('go to the Motion node they are uploaded for, where the agent reads them', async () => {
    const motion = canvas(node('video', { op: { type: 'film' } }))
    await placeUploads([glb(), lottie, settings], at, motion.id)
    expect(motionNode(motion.id)!.data.files!.map((f) => [f.name, f.kind])).toEqual([['robot.glb', 'model'], ['tick.json', 'lottie']])
    expect(told(motionNode(motion.id)!)).toMatchObject({ files: ['comfyreel/robot.glb [input]', 'comfyreel/tick.json [input]'] })
    expect(useReel.getState().nodes).toHaveLength(1)
  })

  it('make a Motion node of their own when uploaded to the canvas', async () => {
    await placeUploads([lottie], at)
    expect(useReel.getState().nodes.map((n) => isMotion(n) && n.data.files?.length)).toEqual([1])
  })

  it('stand in for the model a film reads', async () => {
    const { node: id } = placeFilm({ film: payload })
    await placeUploads([glb('dog.glb')], at, id)
    expect(await modelOf(id)).toBe('comfyreel/dog.glb [input]')
    useReel.getState().patch(id, { files: [] })
    await placeUploads([glb(), glb('dog.glb')], at, id)
    expect(await modelOf(id)).toBe('comfyreel/robot.glb [input]')
  })
})
