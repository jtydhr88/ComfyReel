import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { loadImage } from '../../platform/media'

export interface Person { x: number; y: number; w: number; h: number }

const SCAN = 256

function facesGraph(image: string): PromptGraph {
  return {
    p1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    p2: { class_type: 'LoadImage', inputs: { image: annotated(image) } },
    p3: { class_type: 'CLIPTextEncode', inputs: { clip: ['p1', 1], text: 'face:8' } },
    p4: { class_type: 'SAM3_Detect', inputs: { model: ['p1', 0], image: ['p2', 0], conditioning: ['p3', 0], threshold: 0.4, refine_iterations: 0, individual_masks: true } },
    p5: { class_type: 'MaskToImage', inputs: { mask: ['p4', 0] } },
    p6: { class_type: 'PreviewImage', inputs: { images: ['p5', 0] } },
  }
}

export function bounds(img: HTMLImageElement): Person | null {
  const c = document.createElement('canvas')
  c.width = c.height = SCAN
  const g = c.getContext('2d')!
  g.drawImage(img, 0, 0, SCAN, SCAN)
  const { data } = g.getImageData(0, 0, SCAN, SCAN)
  let [x0, y0, x1, y1] = [SCAN, SCAN, -1, -1]
  for (let y = 0; y < SCAN; y++) {
    for (let x = 0; x < SCAN; x++) {
      if (data[(y * SCAN + x) * 4] < 128) continue
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  }
  return x1 < 0 ? null : { x: x0 / SCAN, y: y0 / SCAN, w: (x1 - x0 + 1) / SCAN, h: (y1 - y0 + 1) / SCAN }
}

export async function findFaces(image: string, w: number, h: number): Promise<number[][]> {
  const files = await waitForFiles(await queuePrompt(facesGraph(image)), 'p6')
  const boxes = await Promise.all(files.map(async (f) => bounds(await loadImage(f))))
  return boxes.filter((b): b is Person => !!b && b.w * b.h > 0.0005).sort((a, b) => a.x - b.x)
    .map((b) => [Math.round(b.x * w), Math.round(b.y * h), Math.round((b.x + b.w) * w), Math.round((b.y + b.h) * h)])
}
