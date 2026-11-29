import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import { vaceGraph } from './subjectVace'
import { capture } from './videoOps'

const MOTION = 'The character from the reference image performing the same motion, pose and camera movement as the control video.'

export async function videoSwitchGraph(video: string, op: Extract<Op, { type: 'videoSwitch' }>): Promise<Built> {
  const { g, w, h } = await vaceGraph(video, op.text || MOTION, op.images, 'comfyreel/switch')
  g.c4.inputs.control_video = capture(g, 'p1', op.control, ['v3', 0], Math.min(w, h))
  return { graph: g, result: 'o2' }
}
