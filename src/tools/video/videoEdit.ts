import { annotated, type PromptGraph } from '../../platform/comfy/api'
import { videoDims } from '../../platform/media'
import type { Built } from '../../generation/ops'
import type { Op } from '../ops'
import type { Link } from '../../generation/customNeeds'
import { snap } from '../../platform/snap'
import { fillPrompt, toolPrompt } from '../../generation/toolPrompts'
import { extendClip, GUIDE, RATE, reshootClip } from './guided'

const side = (v: number) => {
  const r = Math.max(16, Math.round(v))
  return r % 2 ? r - 1 : r
}

/** The pixels a crop box (fractions of the frame) cuts from a `w`×`h` video: even sides for the codec, moved rather than shrunk to stay inside the frame. */
export function cropRect(box: { x: number; y: number; w: number; h: number }, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const [cw, ch] = [Math.min(side(box.w * w), w - (w % 2)), Math.min(side(box.h * h), h - (h % 2))]
  const at = (v: number, room: number) => Math.min(room - (room % 2), snap(v, 2, 0))
  return { x: at(box.x * w, w - cw), y: at(box.y * h, h - ch), w: cw, h: ch }
}

export const EXTEND_MIN = 4

const SKIP = 1 / 24
const CLIP_KEYS = ['clip', 'clip2', 'clip3', 'clip4', 'clip5']

/** A span of the source [from, seconds] (0 seconds: to its end), or a generated clip of which the first `skip` seconds are left out (by default one frame, which repeats the source). */
type Piece = [number, number] | { video: Link; seconds: number; skip?: number }

/** Cuts the pieces together at the source's size; `sound` keeps the source's own track under the whole result instead of each piece's. */
async function splice(g: PromptGraph, video: string, pieces: Piece[], saves: string[], sound = false): Promise<Built> {
  const [width, height, length] = await videoDims(video)
  const src = annotated(video)
  const clips: Record<string, [string, number]> = {}
  let at = 0
  const items = pieces.map((p) => {
    let item
    if (Array.isArray(p)) item = { src, start: at, duration: p[1] || length - p[0], offset: p[0] }
    else {
      const key = CLIP_KEYS[Object.keys(clips).length]
      clips[key] = p.video
      const skip = p.skip ?? SKIP
      item = { src: `@${key}`, start: at, duration: p.seconds - skip, offset: skip }
    }
    at += item.duration
    return sound ? { ...item, muted: true } : item
  })
  for (const id of saves) delete g[id]
  const audio = sound ? [{ src, start: 0, offset: 0, duration: Math.min(at, length) }] : []
  g.jt = { class_type: 'ComfyReelTimeline', inputs: { timeline: JSON.stringify({ width, height, fps: 30, duration: at, video: items, audio }), filename_prefix: 'comfyreel/video', ...clips } }
  return { graph: g, result: 'jt' }
}

/** Whether an instruction is about the sound; a reshoot keeps the source's sound unless it is. */
export const aboutSound = (text: string) => /声|音|说|讲|唱|台词|对白|喊|叫|哭|笑声|\b(?:sound|audio|voice|music|says?|said|speak\w*|sing\w*|sung|shout\w*|dialog\w*|talk\w*|whisper\w*)\b/i.test(text)

function prefixed(g: PromptGraph, tag: string): PromptGraph {
  const shared = new Set(Object.keys(g).filter((id) => g[id].class_type.endsWith('Loader') || g[id].class_type.endsWith('LoaderModelOnly')))
  const rename = (id: string) => (shared.has(id) ? id : `${tag}${id}`)
  const link = (v: unknown) => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number' ? [rename(v[0]), v[1]] : v)
  return Object.fromEntries(Object.entries(g).map(([id, n]) => [rename(id), { ...n, inputs: Object.fromEntries(Object.entries(n.inputs).map(([k, v]) => [k, link(v)])) }]))
}

const CONTINUE = 'Continue this shot seamlessly from the first frame, keeping the same characters, setting, lighting, style and camera language.'

/**
 * Continues the video from the last 22 frames before `until` (one H3 guide clip, with their sound), so the new part carries on the motion
 * as well as the picture; joined, it follows the source from the frame after them.
 */
export async function extendGraph(video: string, op: Extract<Op, { type: 'extend' }>, extra: string): Promise<Built> {
  const { graph, result, video: clip } = await extendClip(video, op.until ?? 0, op.seconds, [CONTINUE_CLIP, extra].filter(Boolean).join('\n'))
  return op.join ? splice(graph, video, [[0, op.until ?? 0], { video: clip, seconds: op.seconds, skip: 0 }], [result]) : { graph, result }
}

const CONTINUE_CLIP = 'Continue this shot seamlessly from its opening frames, keeping the same characters, setting, lighting, style and camera language.'

/** How a reshoot is told what to do: it keeps the shot it sees in <Video 1> and changes what the instruction says. */
export const RESHOOT_PROMPT = 'A re-shoot of <Video 1>: the same place, people, framing, lighting and background people as <Video 1>, with the same timing, but {0}'
const RESHOOT_FREE = 'A new take of this shot that starts and ends on the given frames. {0}'

/**
 * Each segment is shot again by MiniMax H3 with five source frames anchored at both ends, so it joins the source in motion. By default the
 * reference model also sees the segment and keeps the shot (people, background, timing); `free` lets the action change freely between
 * the anchors. The result is cut back into the source; it keeps the source's sound unless the instruction is about the sound.
 */
export async function reshootGraph(video: string, op: Extract<Op, { type: 'reshoot' }>, extra: string): Promise<Built> {
  const [, , length] = await videoDims(video)
  const text = extra || CONTINUE
  const prompt = fillPrompt(op.free ? RESHOOT_FREE : toolPrompt('reshoot', RESHOOT_PROMPT), { 0: text })
  const g: PromptGraph = {}
  const pieces: Piece[] = []
  let at = 0
  const saves: string[] = []
  for (const [i, s] of [...op.segments].sort((a, b) => a.start - b.start).entries()) {
    const tag = `r${i}:`
    const clip = await reshootClip(video, s.start, s.end, prompt, !op.free)
    Object.assign(g, prefixed(clip.graph, tag))
    // the anchored frames come from the source itself: H3 draws them again, close but not the same
    const n = Math.round((s.end - s.start) * RATE)
    const guide = GUIDE / RATE
    if (s.start + guide > at + 0.05) pieces.push([at, s.start + guide - at])
    pieces.push({ video: [`${tag}${clip.video[0]}`, clip.video[1]], seconds: (n - GUIDE) / RATE, skip: guide })
    saves.push(`${tag}${clip.result}`)
    at = s.end - guide
  }
  if (at < length - 0.05) pieces.push([at, 0])
  return splice(g, video, pieces, saves, !aboutSound(extra))
}

export function cropVideoGraph(video: string, op: Extract<Op, { type: 'cropVideo' }>): Built {
  const graph: PromptGraph = {
    v1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
    v2: { class_type: 'VideoCrop', inputs: { video: ['v1', 0], crop: { crop: { x: op.x, y: op.y, width: op.w, height: op.h } } } },
    v3: { class_type: 'SaveVideo', inputs: { video: ['v2', 0], filename_prefix: 'comfyreel/crop', format: 'auto', codec: 'auto' } },
  }
  return { graph, result: 'v3' }
}
