import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { defineChain } from '../../../generation/chains'
import type { Built } from '../../../generation/ops'
import type { ReelNode } from '../../../canvas/store'
import type { Box } from '../videoOps'
import { customApply } from './custom'
import { h3Grid, h3Window } from './h3'
import { maskGraph } from './maskStep'
import { saved, stepFrames, type Ref, type Window } from './pieces'
import { vaceGrid, vaceWindow } from './vace'

export type Engine = 'vace' | 'h3'
export type ClipMode = 'part' | 'area' | 'whole'
type Pt = [number, number]

/** A clicked part: `noun` names it inside `scope`, the box of the object clicked; `look` is what it becomes, in English. */
export interface PartMark { points: Pt[]; box?: Box; noun?: string; scope?: Box; text: string; look?: string }

/** Everything the steps of one clip edit need; kept on the job so it resumes after a reload. */
export interface ClipPlan {
  video: string
  /** The edited reference frame. */
  edited: string
  /** The reference frame's index in the clip. */
  at: number
  mode: ClipMode
  engine: Engine | 'custom'
  /** The custom workflow file that runs the apply step, for engine custom. */
  custom?: string
  size: [number, number]
  work: [number, number]
  fps: number
  frames: number
  audio: boolean
  prompt: string
  parts?: PartMark[]
  /** The changed area on the reference frame (white on transparent); `footprint` adds the people in front of it. */
  region?: string
  footprint?: string
  front?: string[]
  /** A mask step runs first and the result is pasted back through its mask. */
  masked: boolean
  windows: Window[]
  seed: number
}

/** Frames a window takes from the one before (or after) it and keeps as they are. */
const GUIDE = 9
/** Longest run per model: Wan VACE at its working size and MiniMax H3 (about 5 s at 24 fps). */
const MAX: Record<Engine, number> = { vace: 81, h3: 124 }
const gridOf = (engine: Engine | 'custom') => (engine === 'h3' ? h3Grid : engine === 'vace' ? vaceGrid : (n: number) => n)

/**
 * The windows a clip is made in: one when it fits the model, else overlapping runs. The run holding the reference frame goes first; the
 * runs after it start from the last frames of the one before, the runs before it end on the first frames of the one after.
 */
export function windowsOf(n: number, at: number, engine: Engine | 'custom'): Window[] {
  const grid = gridOf(engine)
  const max = engine === 'custom' ? n : MAX[engine]
  if (n <= max) return [{ from: 0, n, grid: grid(n), edited: at }]
  const spans: { from: number; n: number }[] = []
  for (let from = 0; from < n; from += max - GUIDE) {
    spans.push({ from, n: Math.min(max, n - from) })
    if (from + max >= n) break
  }
  const first = spans.findIndex((s) => at < s.from + s.n)
  const forward = [...spans.keys()].filter((i) => i > first)
  const backward = [...spans.keys()].filter((i) => i < first).reverse()
  const done: number[] = []
  const out: Window[] = []
  for (const i of [first, ...forward, ...backward]) {
    const s = spans[i]
    const win: Window = { ...s, grid: grid(s.n) }
    if (i === first) win.edited = at - s.from
    else if (i > first) {
      const prev = spans[i - 1]
      win.guide = { step: done.indexOf(i - 1), side: 'start', count: prev.from + prev.n - s.from }
    } else {
      const next = spans[i + 1]
      win.guide = { step: done.indexOf(i + 1), side: 'end', count: s.from + s.n - next.from }
    }
    done.push(i)
    out.push(win)
  }
  return out
}

export const stepsOf = (plan: ClipPlan) => (plan.masked ? 1 : 0) + plan.windows.length + (plan.windows.length > 1 ? 1 : 0)

/** Joins the windows in clip order, each without the frames it took from its neighbour, under the source's sound. */
function joinGraph(plan: ClipPlan, files: string[]): Built {
  const g: PromptGraph = {
    v1: { class_type: 'LoadVideo', inputs: { file: annotated(plan.video) } },
    v2: { class_type: 'GetVideoComponents', inputs: { video: ['v1', 0] } },
  }
  const order = plan.windows.map((w, i) => ({ w, file: files[i] })).sort((a, b) => a.w.from - b.w.from)
  const parts: Ref[] = order.map(({ w, file }, i) => {
    const skip = w.guide?.side === 'start' ? w.guide.count : 0
    const drop = w.guide?.side === 'end' ? w.guide.count : 0
    return stepFrames(g, `p${i}`, file, skip, w.n - skip - drop, plan.size[0], plan.size[1])
  })
  const frames = parts.slice(1).reduce<Ref>((acc, part, i) => {
    g[`j${i}`] = { class_type: 'ImageBatch', inputs: { image1: acc, image2: part } }
    return [`j${i}`, 0]
  }, parts[0])
  return { graph: g, result: saved(g, frames, plan.audio, true) }
}

/** One apply step: the window on the plan's engine, or the user's workflow for the whole clip. */
async function applyGraph(plan: ClipPlan, index: number, mask: string | null, done: string[][]): Promise<Built> {
  const win = plan.windows[index]
  const whole = plan.windows.length === 1
  if (plan.engine === 'custom') return customApply(plan, mask)
  const seed = plan.seed + index
  const { g, frames } = plan.engine === 'vace' ? vaceWindow(plan, win, plan.prompt, mask!, done, seed) : h3Window(plan, win, plan.prompt, mask, done, seed)
  return { graph: g, result: saved(g, frames, plan.audio, whole) }
}

export const KIND = 'clipEdit'

defineChain(KIND, {
  async step(_node: ReelNode, chain, index, done) {
    const plan = chain.data as ClipPlan
    const first = plan.masked ? 1 : 0
    if (plan.masked && index === 0) return maskGraph(plan)
    const mask = plan.masked ? done[0][0] : null
    const runs = done.slice(first).map((files) => files[0])
    const at = index - first
    if (at < plan.windows.length) return applyGraph(plan, at, mask, done.slice(first))
    return joinGraph(plan, runs)
  },
})

