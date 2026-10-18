import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { uploadCanvas } from '../../platform/media'

interface Rect { x: number; y: number; width: number; height: number }

export interface Moved { mask: HTMLCanvasElement; box: Rect; to: Rect }

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

export function cutout(img: CanvasImageSource, mask: HTMLCanvasElement): HTMLCanvasElement {
  const c = canvas(mask.width, mask.height)
  const g = c.getContext('2d')!
  g.drawImage(mask, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.drawImage(img, 0, 0, mask.width, mask.height)
  return c
}

export async function moveMasks(img: HTMLImageElement, moves: Moved[]) {
  const [w, h] = [img.naturalWidth, img.naturalHeight]
  const hole = canvas(w, h)
  const hg = hole.getContext('2d')!
  hg.fillRect(0, 0, w, h)
  hg.globalCompositeOperation = 'destination-out'
  moves.forEach((m) => hg.drawImage(m.mask, 0, 0))
  const layer = canvas(w, h)
  const lg = layer.getContext('2d')!
  moves.forEach(({ mask, box, to }) => lg.drawImage(cutout(img, mask), box.x, box.y, box.width, box.height, to.x, to.y, to.width, to.height))
  const [holeUrl, layerUrl] = await Promise.all([uploadCanvas(hole, 'move-hole.png'), uploadCanvas(layer, 'move-layer.png')])
  return { hole: holeUrl, layer: layerUrl }
}

export function moveNodes(image: string, op: { hole: string; layer: string }): PromptGraph {
  return {
    mv1: { class_type: 'LoadImage', inputs: { image: annotated(image) } },
    mv2: { class_type: 'LoadImageMask', inputs: { image: annotated(op.hole), channel: 'alpha' } },
    mv3: { class_type: 'GrowMask', inputs: { mask: ['mv2', 0], expand: 12, tapered_corners: true } },
    mv4: { class_type: 'INPAINT_LoadInpaintModel', inputs: { model_name: 'big-lama.pt' } },
    mv5: { class_type: 'INPAINT_InpaintWithModel', inputs: { seed: 0, inpaint_model: ['mv4', 0], image: ['mv1', 0], mask: ['mv3', 0] } },
    mv6: { class_type: 'LoadImage', inputs: { image: annotated(op.layer) } },
    mv7: { class_type: 'LoadImageMask', inputs: { image: annotated(op.layer), channel: 'alpha' } },
    mv8: { class_type: 'InvertMask', inputs: { mask: ['mv7', 0] } },
    mv9: { class_type: 'ImageCompositeMasked', inputs: { destination: ['mv5', 0], source: ['mv6', 0], x: 0, y: 0, resize_source: false, mask: ['mv8', 0] } },
  }
}
