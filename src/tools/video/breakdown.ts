import { uploadFile } from '../../platform/comfy/api'
import { ask } from '../../platform/llm'
import { BASE } from '../../canvas/layout'
import { canvasBlob, openVideo, seek, uploadCanvas } from '../../platform/media'
import { fill } from '../../platform/prompt'
import { rightOf } from '../../canvas/placement'
import { parseScript, SCRIPT_SYSTEM } from '../../script/script'
import { useReel, type ReelNode } from '../../canvas/store'
import { clock } from '../../timeline/model'
import request from './prompts/breakdown.md?raw'

export type Dimension = 'storyboard' | 'camera' | 'music' | 'style'

const STEP = 0.25
const THUMB_W = 64
const THUMB_H = 36
const CUT = 22
const MIN_SHOT = 0.8
const MAX_SHOTS = 24
const SHEET_W = 384
const SHEET_COLS = 4

export async function detectShots(src: string): Promise<{ video: HTMLVideoElement; shots: { start: number; end: number }[] }> {
  const video = await openVideo(src, 'data')
  const c = document.createElement('canvas')
  c.width = THUMB_W
  c.height = THUMB_H
  const g = c.getContext('2d', { willReadFrequently: true })!
  const cuts = [0]
  let prev: Uint8ClampedArray | null = null
  for (let t = 0; t < video.duration; t += STEP) {
    await seek(video, t)
    g.drawImage(video, 0, 0, THUMB_W, THUMB_H)
    const data = g.getImageData(0, 0, THUMB_W, THUMB_H).data
    if (prev) {
      let diff = 0
      for (let i = 0; i < data.length; i += 4) diff += Math.abs(data[i] - prev[i]) + Math.abs(data[i + 1] - prev[i + 1]) + Math.abs(data[i + 2] - prev[i + 2])
      if (diff / (THUMB_W * THUMB_H * 3) > CUT && t - cuts[cuts.length - 1] >= MIN_SHOT) cuts.push(t)
    }
    prev = data
  }
  const bounds = [...cuts, video.duration]
  const shots = bounds.slice(0, -1).map((start, i) => ({ start, end: bounds[i + 1] }))
  while (shots.length > MAX_SHOTS) {
    const i = shots.reduce((best, s, j) => (j && s.end - s.start < shots[best].end - shots[best].start ? j : best), 1)
    shots[i - 1] = { start: shots[i - 1].start, end: shots[i].end }
    shots.splice(i, 1)
  }
  return { video, shots }
}

export async function frameAt(video: HTMLVideoElement, t: number, width: number): Promise<HTMLCanvasElement> {
  await seek(video, t)
  const c = document.createElement('canvas')
  c.width = width
  c.height = Math.round(width * video.videoHeight / Math.max(1, video.videoWidth))
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height)
  return c
}

export async function sheet(frames: HTMLCanvasElement[], shots: { start: number; end: number }[]): Promise<Blob> {
  const h = frames[0].height * (SHEET_W / frames[0].width)
  const rows = Math.ceil(frames.length / SHEET_COLS)
  const c = document.createElement('canvas')
  c.width = SHEET_W * SHEET_COLS
  c.height = Math.round(h * rows)
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.font = 'bold 22px sans-serif'
  frames.forEach((f, i) => {
    const x = (i % SHEET_COLS) * SHEET_W
    const y = Math.floor(i / SHEET_COLS) * h
    g.drawImage(f, x, y, SHEET_W, h)
    const label = `${i + 1}  ${clock(shots[i].start)}-${clock(shots[i].end)}`
    g.fillStyle = 'rgba(0,0,0,0.7)'
    g.fillRect(x, y, g.measureText(label).width + 16, 32)
    g.fillStyle = '#fff'
    g.fillText(label, x + 8, y + 24)
  })
  return canvasBlob(c)
}

const FOCUS: Record<Dimension, string> = {
  storyboard: 'what happens in each shot, shot size and composition',
  camera: 'camera movement and on-screen motion in each shot, judged from the frame and the shot length',
  music: 'the likely sound design and music for each shot and for the whole film, written in each shot\'s audio field',
  style: 'the overall visual style, colour grade and lighting, written into visual_style and each shot\'s lighting',
}

const ALL: Dimension[] = ['storyboard', 'camera', 'music', 'style']

export function shotRequest(shots: { start: number; end: number }[], dims: Dimension[], note: string) {
  const timing = shots.map((s, i) => `${i + 1}: ${s.start.toFixed(1)}s-${s.end.toFixed(1)}s (${(s.end - s.start).toFixed(1)}s)`).join('\n')
  const focus = dims.map((d) => FOCUS[d]).join('; ')
  return [fill(request, { count: shots.length, timing, focus }), note].filter(Boolean).join('\n\n')
}

async function analyse(src: string, dims: Dimension[], onStage: (stage: 'detect' | 'frames' | 'analyse') => void, system = SCRIPT_SYSTEM, note = '') {
  onStage('detect')
  const { video, shots } = await detectShots(src)
  onStage('frames')
  const big: string[] = []
  const small: HTMLCanvasElement[] = []
  for (const [i, s] of shots.entries()) {
    const mid = (s.start + s.end) / 2
    small.push(await frameAt(video, mid, SHEET_W))
    big.push(await uploadCanvas(await frameAt(video, mid, 1024), `breakdown-${i + 1}.png`))
  }
  const contact = await uploadFile(await sheet(small, shots), 'breakdown-sheet.png')
  onStage('analyse')
  return { raw: await ask(shotRequest(shots, dims, note), system, [contact]), big, video }
}

export const shotListFrom = (src: string, system: string, note: string) => analyse(src, ALL, () => {}, system, note).then((r) => r.raw)

export async function breakdown(node: ReelNode, src: string, dims: Dimension[], onStage: (stage: 'detect' | 'frames' | 'analyse') => void): Promise<string> {
  const { raw, big, video } = await analyse(src, dims, onStage)
  const script = parseScript(raw)
  const { addNode, link } = useReel.getState()
  const at = rightOf(node, BASE, BASE)
  const frames = addNode('image', { x: at.x, y: at.y }, { name: `${node.data.name} · keyframes`, outputs: big, aspect: video.videoWidth / Math.max(1, video.videoHeight) })
  link(node.id, frames)
  const id = addNode('script', { x: at.x + BASE + 120, y: at.y }, { name: script.title || `${node.data.name} · breakdown`, script })
  link(frames, id)
  return id
}
