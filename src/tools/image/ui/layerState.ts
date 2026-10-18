import { create } from 'zustand'

import { uploadFile } from '../../../platform/comfy/api'
import { absolute, size } from '../../../canvas/commands'
import { t } from '../../../platform/i18n'
import { run } from '../../../generation/jobs'
import { importLayer, isLayered, lock } from '../layerImport'
import { drawLayer, layerOf, mergeLayers, redrawLayer, type Layer } from '../layers'
import { canvasBlob, loadImage } from '../../../platform/media'
import { useReel, type ReelNode } from '../../../canvas/store'
import { ask } from '../../../ui/ask'
import { toast } from '../../../ui/Toast'
import { useTool } from '../../mode'

export interface Shape { alpha: Uint8ClampedArray; iw: number; ih: number; box: [number, number, number, number] }

interface LayerEdit {
  node: string
  layers: Layer[]
  shapes: Record<string, Shape>
  size: [number, number]
  sel: number
  touched: Set<string>
  clip: Layer | null
  menu: { x: number; y: number } | null
  busy: '' | 'redraw' | 'merge' | 'out'
  redrawing: boolean
  set: (part: Partial<Omit<LayerEdit, 'set'>>) => void
}

export const useLayers = create<LayerEdit>((set) => ({ node: '', layers: [], shapes: {}, size: [1, 1], sel: 0, touched: new Set(), clip: null, menu: null, busy: '', redrawing: false, set }))

async function shapeOf(src: string): Promise<Shape> {
  const img = await loadImage(src)
  const [iw, ih] = [img.naturalWidth, img.naturalHeight]
  const c = document.createElement('canvas')
  c.width = iw
  c.height = ih
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  const data = g.getImageData(0, 0, iw, ih).data
  const alpha = new Uint8ClampedArray(iw * ih)
  let [x0, y0, x1, y1] = [iw, ih, -1, -1]
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = data[i * 4 + 3]
    if (alpha[i] < 16) continue
    const [x, y] = [i % iw, Math.floor(i / iw)]
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  return { alpha, iw, ih, box: x1 < 0 ? [0, 0, 1, 1] : [x0 / iw, y0 / ih, (x1 + 1) / iw, (y1 + 1) / ih] }
}

async function addShapes(srcs: string[]) {
  const missing = srcs.filter((s) => !useLayers.getState().shapes[s])
  const found = await Promise.all(missing.map(shapeOf))
  useLayers.setState((s) => ({ shapes: { ...s.shapes, ...Object.fromEntries(missing.map((src, i) => [src, found[i]])) } }))
}

export async function openLayers(node: ReelNode) {
  useLayers.setState({ node: node.id, layers: [], shapes: {}, sel: 0, touched: new Set(), clip: null, menu: null, busy: '', redrawing: false })
  const layers = await Promise.all(node.data.outputs.map(layerOf))
  if (useLayers.getState().node !== node.id) return
  useLayers.setState({ layers, size: [layers[0].w, layers[0].h], sel: layers.length - 1 })
  await addShapes(node.data.outputs)
}

export function hit(l: Layer, shape: Shape | undefined, px: number, py: number): boolean {
  if (!shape) return px >= l.x && px <= l.x + l.w && py >= l.y && py <= l.y + l.h
  const a = (-l.rot * Math.PI) / 180
  const [dx, dy] = [px - l.x - l.w / 2, py - l.y - l.h / 2]
  let [u, v] = [(dx * Math.cos(a) - dy * Math.sin(a)) / l.w, (dx * Math.sin(a) + dy * Math.cos(a)) / l.h]
  if (l.flipX) u = -u
  if (l.flipY) v = -v
  const [x, y] = [Math.floor((u + 0.5) * shape.iw), Math.floor((v + 0.5) * shape.ih)]
  return x >= 0 && y >= 0 && x < shape.iw && y < shape.ih && shape.alpha[y * shape.iw + x] >= 16
}

export function visibleBox(l: Layer, shape: Shape | undefined): [number, number, number, number] {
  const [bx0, by0, bx1, by1] = shape?.box ?? [0, 0, 1, 1]
  const [ex0, ex1] = l.flipX ? [1 - bx1, 1 - bx0] : [bx0, bx1]
  const [ey0, ey1] = l.flipY ? [1 - by1, 1 - by0] : [by0, by1]
  return [l.x + ex0 * l.w, l.y + ey0 * l.h, l.x + ex1 * l.w, l.y + ey1 * l.h]
}

const mark = (src: string) => useLayers.setState((s) => ({ touched: new Set(s.touched).add(src) }))

export function update(i: number, part: Partial<Layer>) {
  if (i === 0) return
  const { layers, set } = useLayers.getState()
  set({ layers: layers.map((l, j) => (j === i ? { ...l, ...part } : l)) })
  mark(layers[i].src)
}

export function order(to: number) {
  const { layers, sel, set } = useLayers.getState()
  if (sel === 0) return
  const next = [...layers]
  const [l] = next.splice(sel, 1)
  const at = Math.max(1, Math.min(next.length, to))
  next.splice(at, 0, l)
  set({ layers: next, sel: at })
  mark(l.src)
}

export function remove() {
  const { layers, sel, set } = useLayers.getState()
  if (sel === 0 || layers.length < 2) return
  set({ layers: layers.filter((_, i) => i !== sel), sel: Math.max(0, sel - 1) })
  mark(layers[sel].src)
}

export function insert(l: Layer) {
  const { layers, set } = useLayers.getState()
  set({ layers: [...layers, { ...l, x: l.x + 24, y: l.y + 24 }], sel: layers.length })
  mark(l.src)
}

export async function copyImage() {
  const { layers, sel, set } = useLayers.getState()
  const l = layers[sel]
  if (!l) return
  set({ clip: l })
  const blob = await (await fetch(l.src)).blob()
  await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]).catch(() => undefined)
}

export async function closeLayers() {
  const { touched } = useLayers.getState()
  if (touched.size && !(await ask({ title: t('p2.layers.discardTitle'), message: t('p2.layers.discardMessage', touched.size), confirm: t('p2.layers.discard'), cancel: t('p2.layers.keep') }))) return
  useTool.getState().close()
}

export async function reseparate(node: ReelNode) {
  if (!(await ask({ title: t('p2.layers.reseparateTitle'), message: t('p2.layers.reseparateMessage') }))) return
  useReel.getState().patch(node.id, { outputs: [], current: 0 })
  useTool.getState().close()
  void run(node.id)
}

export async function merge(node: ReelNode) {
  const { layers, size: [w, h], set } = useLayers.getState()
  set({ busy: 'merge' })
  try {
    const url = await mergeLayers(layers, w, h)
    useReel.getState().patch(node.id, { outputs: [url], current: 0, op: undefined, aspect: w / h })
    toast(t('p2.layers.merged'))
    useTool.getState().close()
  } catch {
    toast(t('layers.mergeFailed'), true)
  } finally {
    set({ busy: '' })
  }
}

export async function redraw(prompt: string) {
  const { layers, sel, set } = useLayers.getState()
  const l = layers[sel]
  set({ busy: 'redraw' })
  try {
    const src = await redrawLayer(l.src, prompt)
    await addShapes([src])
    update(useLayers.getState().layers.indexOf(l), { src, redrawn: true })
    set({ redrawing: false })
  } catch {
    toast(t('layers.redrawFailed'), true)
  } finally {
    set({ busy: '' })
  }
}

async function cutLayer(l: Layer): Promise<{ blob: Blob; box: [number, number, number, number] }> {
  const a = (l.rot * Math.PI) / 180
  const [bw, bh] = [Math.abs(l.w * Math.cos(a)) + Math.abs(l.h * Math.sin(a)), Math.abs(l.w * Math.sin(a)) + Math.abs(l.h * Math.cos(a))]
  const [ox, oy] = [l.x + l.w / 2 - bw / 2, l.y + l.h / 2 - bh / 2]
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bw))
  c.height = Math.max(1, Math.round(bh))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.translate(-ox, -oy)
  drawLayer(g, await loadImage(l.src), l)
  const { data } = g.getImageData(0, 0, c.width, c.height)
  let [x0, y0, x1, y1] = [c.width, c.height, -1, -1]
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 16) continue
    const p = (i - 3) / 4
    const [x, y] = [p % c.width, Math.floor(p / c.width)]
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (x1 < 0) [x0, y0, x1, y1] = [0, 0, c.width - 1, c.height - 1]
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
  return { blob: await canvasBlob(out), box: [ox + x0, oy + y0, out.width, out.height] }
}

type At = (x: number, y: number) => { x: number; y: number }

async function cutToNode(node: ReelNode, l: Layer, rest: () => string[], name: string, at: At): Promise<string> {
  const { blob, box } = await cutLayer(l)
  const url = await uploadFile(blob, 'layer.png')
  const { addNode, patch } = useReel.getState()
  patch(node.id, { outputs: rest(), current: 0 })
  return addNode('image', at(box[0], box[1]), { outputs: [url], aspect: box[2] / box[3], name })
}

async function appendLayer(src: string) {
  const l = await layerOf(src)
  const { layers, set } = useLayers.getState()
  set({ layers: [...layers, l], sel: layers.length })
  await addShapes([src])
}

export async function moveOut(node: ReelNode, i: number, at: At) {
  const { layers, busy, set } = useLayers.getState()
  const l = layers[i]
  if (i === 0 || layers.length < 2 || busy) return
  set({ busy: 'out' })
  try {
    await cutToNode(node, l, () => useLayers.getState().layers.filter((x) => x !== l).map((x) => x.src), t('layers.layer', i), at)
    const rest = useLayers.getState().layers.filter((x) => x !== l)
    const { nodes, edges, setGraph } = useReel.getState()
    setGraph(nodes.map((n) => ({ ...n, selected: n.id === node.id })), edges)
    set({ layers: rest, sel: Math.min(useLayers.getState().sel, rest.length - 1) })
    toast(t('p3.layers.out'))
  } catch {
    toast(t('p3.layers.outFailed'), true)
  } finally {
    set({ busy: '' })
  }
}

const editing = (id: string) => { const { node, tool } = useTool.getState(); return node === id && tool === 'layerEdit' }

export async function importToLayers(sourceId: string, targetId: string): Promise<boolean> {
  const url = await importLayer(sourceId, targetId)
  if (url && editing(targetId)) await appendLayer(url)
  return !!url
}

export const layerToCanvas = (nodeId: string, src: string) => lock(`out:${nodeId}:${src}`, async () => {
  const { nodes } = useReel.getState()
  const node = nodes.find((n) => n.id === nodeId)
  const i = node?.data.outputs.indexOf(src) ?? -1
  if (!node || !isLayered(node) || i < 1) return false
  const l = await layerOf(src)
  const p = absolute(node, nodes)
  const [w, h] = size(node)
  const at = (x: number, y: number) => ({ x: p.x + (x / l.w) * w, y: p.y + (y / l.h) * h })
  if (editing(nodeId)) {
    const j = useLayers.getState().layers.findIndex((x) => x.src === src)
    await moveOut(node, j, at)
    return j > 0
  }
  const id = await cutToNode(node, l, () => useReel.getState().nodes.find((n) => n.id === nodeId)!.data.outputs.filter((x) => x !== src), t('layers.layer', i), at)
  const { nodes: next, edges, setGraph } = useReel.getState()
  setGraph(next.map((n) => ({ ...n, selected: n.id === id })), edges)
  return true
})