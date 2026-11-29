import { annotated, uploadFile, type PromptGraph } from '../../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { bakeMockup, type MockupSources, type Placement } from './mockupGl'
import { loadImage, uploadCanvas } from '../../platform/media'
import { capture } from '../video/videoOps'

/** Depth is read at this size on the photo's short side. */
const DEPTH_SIZE = 768

function surfaceGraph(photo: string): PromptGraph {
  const g: PromptGraph = { 1: { class_type: 'LoadImage', inputs: { image: annotated(photo) } } }
  return Object.assign(g, {
    3: { class_type: 'PreviewImage', inputs: { images: capture(g, '2', 'depth', ['1', 0], DEPTH_SIZE) } },
    4: { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: 'birefnet.safetensors' } },
    5: { class_type: 'RemoveBackground', inputs: { bg_removal_model: ['4', 0], image: ['1', 0] } },
    6: { class_type: 'MaskToImage', inputs: { mask: ['5', 0] } },
    7: { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  })
}

export async function findSurface(photo: string): Promise<{ depth: string; mask: string }> {
  const id = await queuePrompt(surfaceGraph(photo))
  const [[depth], [mask]] = [await waitForFiles(id, '3'), await waitForFiles(id, '7')]
  return { depth, mask }
}

export async function bakeToFile(sources: MockupSources, placement: Placement): Promise<string> {
  return uploadFile(await bakeMockup(sources, placement), 'mockup.png')
}

const CHANGED = 12

/** The area the design covers in a baked mockup: the pixels that differ from the photo, as an edit mask (transparent = change, black = keep). */
export async function designMask(photo: string, baked: string): Promise<string> {
  const [a, b] = await Promise.all([loadImage(photo), loadImage(baked)])
  const [w, h] = [b.naturalWidth, b.naturalHeight]
  const read = (img: HTMLImageElement) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(img, 0, 0, w, h)
    return g.getImageData(0, 0, w, h)
  }
  const [pa, pb] = [read(a).data, read(b)]
  const out = pb.data
  for (let i = 0; i < out.length; i += 4) {
    const moved = Math.max(Math.abs(out[i] - pa[i]), Math.abs(out[i + 1] - pa[i + 1]), Math.abs(out[i + 2] - pa[i + 2])) > CHANGED
    out.set([0, 0, 0, moved ? 0 : 255], i)
  }
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  c.getContext('2d')!.putImageData(pb, 0, 0)
  return uploadCanvas(c, 'mockup-mask.png')
}
