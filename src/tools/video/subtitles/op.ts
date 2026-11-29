import { annotated, loadNamed, type PromptGraph } from '../../../platform/comfy/api'
import { mediaInfo } from '../../../platform/mediaInfo'
import { seed } from '../../../generation/workflows'
import { chained, type Built } from '../../../generation/ops'
import { defineChain } from '../../../generation/chains'
import { resolveCustom } from '../../../generation/customWorkflows'
import type { ReelNode } from '../../../canvas/store'
import type { Box } from '../videoOps'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { removeSubtitles: { type: 'removeSubtitles'; boxes?: Box[] } }
}

export const CHUNK = 121
const AREA = 1280 * 720

export interface Piece { from: number; frames: number; padded: number }

export interface NosubPlan { video: string; fps: number; width: number; height: number; audio: boolean; pieces: Piece[]; size: [number, number]; boxes?: Box[]; seed: number }

export function piecesOf(frames: number, chunk = CHUNK): Piece[] {
  const out: Piece[] = []
  for (let from = 0; from < frames; from += chunk) {
    const n = Math.min(chunk, frames - from)
    out.push({ from, frames: n, padded: Math.max(9, Math.ceil((n - 1) / 8) * 8 + 1) })
  }
  return out
}

export function firstPass(width: number, height: number): [number, number] {
  const k = Math.min(1, Math.sqrt(AREA / (width * height)))
  const half = (v: number) => Math.max(128, Math.round((v * k) / 2 / 32) * 32)
  return [half(width), half(height)]
}

function relink(g: PromptGraph, from: string, to: (out: number) => unknown) {
  for (const n of Object.values(g)) {
    for (const [k, v] of Object.entries(n.inputs)) if (Array.isArray(v) && v[0] === from) n.inputs[k] = to(v[1] as number)
  }
}

export async function pieceGraph(plan: NosubPlan, piece: Piece): Promise<Built> {
  const { graph: g, id } = await loadNamed('remove-subtitles-ltx23.api.json', 'video', 'seed', 'resize', 'latent', 'resizeHigh', 'create', 'frames', 'save')
  const [w, h] = plan.size
  const fps = plan.fps
  delete g[id.video]
  delete g[id.frames]
  for (const key of Object.keys(g)) if (g[key].class_type === 'GetVideoComponents') delete g[key]
  g.p1 = {
    class_type: 'VHS_LoadVideo',
    inputs: { video: annotated(plan.video), force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: piece.frames, skip_first_frames: piece.from, select_every_nth: 1 },
  }
  let images: [string, number] = ['p1', 0]
  if (piece.padded > piece.frames) {
    g.p2 = { class_type: 'ImageFromBatch', inputs: { image: ['p1', 0], batch_index: piece.frames - 1, length: 1 } }
    g.p3 = { class_type: 'RepeatImageBatch', inputs: { image: ['p2', 0], amount: piece.padded - piece.frames } }
    g.p4 = { class_type: 'ImageBatch', inputs: { image1: ['p1', 0], image2: ['p3', 0] } }
    images = ['p4', 0]
  }
  const audio: [string, number] = plan.audio ? ['p1', 2] : ['p5', 0]
  if (!plan.audio) g.p5 = { class_type: 'EmptyAudio', inputs: { duration: piece.padded / fps, sample_rate: 44100, channels: 2 } }
  relink(g, id.frames, (out) => (out === 0 ? images : out === 1 ? audio : fps))
  delete g[id.create].inputs.audio
  g[id.create].inputs.fps = fps
  g[id.seed].inputs.noise_seed = plan.seed
  Object.assign(g[id.resize].inputs, { 'resize_type.width': w, 'resize_type.height': h })
  Object.assign(g[id.latent].inputs, { width: w, height: h })
  Object.assign(g[id.resizeHigh].inputs, { 'resize_type.width': w * 2, 'resize_type.height': h * 2 })
  g[id.save].inputs.filename_prefix = 'comfyreel/nosub-part'
  return { graph: g, result: id.save }
}

export function mergeGraph(plan: NosubPlan, files: string[]): Built {
  const spec = {
    source: annotated(plan.video),
    chunks: plan.pieces.map((p, i) => ({ file: annotated(files[i]), frames: p.frames })),
    mode: plan.boxes?.length ? 'Text' : 'Subtitle',
    boxes: plan.boxes ?? [],
  }
  return { graph: { m1: { class_type: 'ComfyReelSubtitleMerge', inputs: { spec: JSON.stringify(spec), filename_prefix: 'comfyreel/nosub' } } }, result: 'm1', runOn: 'local' }
}

export async function planOf(video: string, boxes?: Box[]): Promise<NosubPlan> {
  const info = await mediaInfo(video)
  if (!info.frames) throw new Error('could not read the video')
  return {
    video, fps: info.fps, width: info.width, height: info.height, audio: info.audio,
    pieces: piecesOf(info.frames), size: firstPass(info.width, info.height), ...(boxes?.length ? { boxes } : {}), seed: seed(),
  }
}

const KIND = 'removeSubtitles'

defineChain(KIND, {
  async step(_node: ReelNode, chain, index, done) {
    const plan = chain.data as NosubPlan
    return index < plan.pieces.length ? pieceGraph(plan, plan.pieces[index]) : mergeGraph(plan, done.map((files) => files[0]))
  },
})

export default {
  type: 'removeSubtitles',
  output: 'video',
  needs: 'video',
  async build(op, inputs) {
    const custom = op.boxes?.length ? null : await resolveCustom('removeSubtitles', { video: annotated(inputs.videos[0]) })
    if (custom) return custom
    const plan = await planOf(inputs.videos[0], op.boxes)
    return chained({ kind: KIND, steps: plan.pieces.length + 1, data: plan })
  },
  agent: { name: 'remove_subtitles', params: () => ({ type: 'removeSubtitles' }) },
} satisfies OpDef<'removeSubtitles'>
