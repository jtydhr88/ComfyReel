import type { Built } from './ops'
import { vaceGraph } from '../tools/video/subjectVace'
import { capture } from '../tools/video/videoOps'

const KEEP = 'Keep the original motion, framing and camera movement.'

export async function videoEditGraph(video: string, prompt: string, images: string[]): Promise<Built> {
  const { g, w, h } = await vaceGraph(video, `${prompt}\n${KEEP}`, images, 'comfyreel/edit')
  g.p1 = capture('depth', ['v3', 0], Math.min(w, h))
  g.c4.inputs.control_video = ['p1', 0]
  if (!images.length) {
    g.f1 = { class_type: 'ImageFromBatch', inputs: { image: ['v3', 0], batch_index: 0, length: 1 } }
    g.c4.inputs.reference_image = ['f1', 0]
  }
  return { graph: g, result: 'o2' }
}
