import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import { videoSize } from '../../generation/size'
import { i2vGraph } from '../../generation/workflows'
import { snap } from '../../platform/snap'

const side = (v: number) => {
  const r = Math.max(16, Math.round(v))
  return r % 2 ? r - 1 : r
}

async function h3Clip(video: string, first: string, last: string | null, prompt: string, seconds: number) {
  const [w, h] = await videoDims(video)
  return i2vGraph(first, last, prompt, videoSize(w / h), seconds)
}

export const EXTEND_MIN = 4

const SKIP = 1 / 24
const CLIP_KEYS = ['clip', 'clip2', 'clip3', 'clip4', 'clip5']

type Piece = [number, number] | { video: string; seconds: number }

async function splice(g: PromptGraph, video: string, pieces: Piece[]): Promise<Built> {
  const [width, height, length] = await videoDims(video)
  const src = annotated(video)
  const clips: Record<string, [string, number]> = {}
  let at = 0
  const items = pieces.map((p) => {
    let item
    if (Array.isArray(p)) item = { src, start: at, duration: p[1] || length - p[0], offset: p[0] }
    else {
      const key = CLIP_KEYS[Object.keys(clips).length]
      clips[key] = [p.video, 0]
      item = { src: `@${key}`, start: at, duration: p.seconds - SKIP, offset: SKIP }
    }
    at += item.duration
    return item
  })
  for (const id of Object.keys(g)) if (g[id].class_type === 'SaveVideo') delete g[id]
  g.jt = { class_type: 'ComfyReelTimeline', inputs: { timeline: JSON.stringify({ width, height, fps: 30, duration: at, video: items }), filename_prefix: 'comfyreel/video', ...clips } }
  return { graph: g, result: 'jt' }
}

function prefixed(g: PromptGraph, tag: string): PromptGraph {
  const shared = new Set(Object.keys(g).filter((id) => g[id].class_type.endsWith('Loader') || g[id].class_type.endsWith('LoaderModelOnly')))
  const rename = (id: string) => (shared.has(id) ? id : `${tag}${id}`)
  const link = (v: unknown) => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number' ? [rename(v[0]), v[1]] : v)
  return Object.fromEntries(Object.entries(g)
    .filter(([id]) => !shared.has(id))
    .map(([id, n]) => [rename(id), { ...n, inputs: Object.fromEntries(Object.entries(n.inputs).map(([k, v]) => [k, link(v)])) }]))
}

const CONTINUE = 'Continue this shot seamlessly from the first frame, keeping the same characters, setting, lighting, style and camera language.'

export async function extendGraph(video: string, op: Extract<Op, { type: 'extend' }>, extra: string): Promise<Built> {
  const { graph, result, id } = await h3Clip(video, op.frame, null, [CONTINUE, extra].filter(Boolean).join('\n'), op.seconds)
  return op.join ? splice(graph, video, [[0, op.until ?? 0], { video: id.video, seconds: op.seconds }]) : { graph, result }
}

export async function reshootGraph(video: string, op: Extract<Op, { type: 'reshoot' }>, extra: string): Promise<Built> {
  const [, , length] = await videoDims(video)
  const g: PromptGraph = {}
  const pieces: Piece[] = []
  let at = 0
  let result = ''
  for (const [i, s] of [...op.segments].sort((a, b) => a.start - b.start).entries()) {
    const seconds = Math.round((s.end - s.start) * 100) / 100
    const tag = i ? `r${i}:` : ''
    const clip = await h3Clip(video, s.first, s.last, extra || CONTINUE, seconds)
    Object.assign(g, tag ? prefixed(clip.graph, tag) : clip.graph)
    if (s.start > at + 0.05) pieces.push([at && at + SKIP, s.start - (at && at + SKIP)])
    pieces.push({ video: `${tag}${clip.id.video}`, seconds })
    if (!tag) result = clip.result
    at = s.end
  }
  if (at < length - 0.05) pieces.push([at + SKIP, 0])
  return pieces.length > 1 ? splice(g, video, pieces) : { graph: g, result }
}

export function cropVideoGraph(video: string, op: Extract<Op, { type: 'cropVideo' }>): Built {
  const graph: PromptGraph = {
    v1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
    v2: { class_type: 'VideoCrop', inputs: { video: ['v1', 0], crop: { crop: { x: snap(op.x, 2), y: snap(op.y, 2), width: side(op.w), height: side(op.h) } } } },
    v3: { class_type: 'SaveVideo', inputs: { video: ['v2', 0], filename_prefix: 'comfyreel/crop', format: 'auto', codec: 'auto' } },
  }
  return { graph, result: 'v3' }
}
