import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { editGraph, withCutout } from '../../generation/workflows'
import { loadImage, uploadCanvas } from '../../platform/media'

export interface Layer { src: string; x: number; y: number; w: number; h: number; rot: number; flipX: boolean; flipY: boolean; redrawn?: boolean }

export async function layerOf(src: string): Promise<Layer> {
  const img = await loadImage(src)
  return { src, x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight, rot: 0, flipX: false, flipY: false }
}

export function drawLayer(g: CanvasRenderingContext2D, img: HTMLImageElement, l: Layer) {
  g.save()
  g.translate(l.x + l.w / 2, l.y + l.h / 2)
  g.rotate((l.rot * Math.PI) / 180)
  g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1)
  g.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h)
  g.restore()
}

async function flatten(layers: Layer[], w: number, h: number): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  for (const l of layers) drawLayer(g, await loadImage(l.src), l)
  return c
}

export const mergeLayers = async (layers: Layer[], w: number, h: number) => uploadCanvas(await flatten(layers, w, h), 'layers-merged.png')

export async function redrawLayer(src: string, prompt: string): Promise<string> {
  const { graph, result } = await editGraph(src, `${prompt} Preserve all transparent pixels and the alpha boundary.`)
  await withCutout(graph, result)
  const [out] = await waitForFiles(await queuePrompt(graph), result)
  return out
}

export function splitPrompt(text: string, boxes: number[][]): string {
  if (!boxes.length) return text
  const region = boxes.map((b) => `<bbox>${b.join(' ')}</bbox>`).join(' and ')
  return `${text ? `${text} ` : ''}Split the objects within ${region} into separate editable transparent layers, and keep the background as the base layer.`
}
