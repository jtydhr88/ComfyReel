import { annotated, type PromptGraph } from '../platform/comfy/api'
import { interrupt } from '../platform/comfy/queue'
import { groupNodes } from '../canvas/commands'
import { focusOn } from '../canvas/focus'
import { inputKey } from './generate'
import { t } from '../platform/i18n'
import { shortId } from '../platform/id'
import { cancel, run, runBuilt, type JobKind } from './jobs'
import { BASE } from '../canvas/layout'
import { ask } from '../platform/llm'
import { fill } from '../platform/prompt'
import longVideo from './prompts/long-video.md?raw'
import { videoDims } from '../platform/media'
import { AUTO_RATIO, modelsFor } from './models'
import { defaultSettings } from './settings'
import type { Built } from './ops'
import { rightOf } from '../canvas/placement'
import { currentOutput, isKind, kindNode, nodeById, upstream, useReel, type NodeOf, type ReelNode } from '../canvas/store'

const LONG_JOB = 'long-'
export const LONG_RANGE = { min: 30, max: 300, default: 30 }
export const LONG_RESOLUTIONS = ['480p', '720p', '1080p']
const SEGMENT = 15
const GAP = 80

interface Segment { image: string; prompt: string; duration: number }

export const planSystem = (count: number, seconds: number) => fill(longVideo, { count, seconds, segment: SEGMENT })

async function planLong(node: NodeOf<'video'>): Promise<Segment[]> {
  const seconds = node.data.settings.duration
  const count = Math.ceil(seconds / SEGMENT)
  const text = await ask(node.data.prompt.trim(), planSystem(count, seconds), upstream(node.id).filter((n) => n.type === 'image' && n.data.outputs.length).map((n) => n.data.outputs[0]).slice(0, 1))
  const list: Segment[] = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1))
  return list.filter((s) => s.prompt?.trim()).map((s) => ({
    image: (s.image || s.prompt).trim(),
    prompt: s.prompt.trim(),
    duration: Math.min(SEGMENT, Math.max(5, Math.round(Number(s.duration) || SEGMENT))),
  }))
}

const longGroupRef = (id: string) => `${id}:long`

const pairsOf = (n: ReelNode | undefined) => (isKind(n, 'video') && n.data.long) || []

export const longGroup = (id: string) => useReel.getState().nodes.find((n) => n.type === 'group' && n.data.scriptRef === longGroupRef(id))

function expand(node: NodeOf<'video'>, plan: Segment[]): [string, string][] {
  const { addNode, link, patch } = useReel.getState()
  const refs = upstream(node.id).filter((n) => n.type === 'image')
  const { ratio, resolution, quality } = node.data.settings
  const width = node.measured?.width ?? BASE
  const origin = rightOf(node, 2 * width + GAP, plan.length * (BASE + GAP))
  const pairs = plan.map((s, i): [string, string] => {
    const y = origin.y + i * (BASE + GAP)
    const frame = addNode('image', { x: origin.x, y }, { name: `${t('long.keyframe')} ${i + 1}`, prompt: s.image, model: modelsFor('image')[0].id })
    patch(frame, { settings: { ...defaultSettings('image'), ratio: ratio === 'auto' ? '16:9' : ratio, resolution: '1K' } })
    refs.forEach((r) => link(r.id, frame))
    const video = addNode('video', { x: origin.x + width + GAP, y }, { name: `${node.data.name} · ${i + 1}`, prompt: s.prompt, model: node.data.model })
    patch(video, { settings: { ...defaultSettings('video'), mode: 'image', ratio: 'auto', resolution, quality, duration: s.duration, count: 1 } })
    link(frame, video)
    return [frame, video]
  })
  const group = groupNodes(pairs.flat(), t('long.group'), longGroupRef(node.id))
  const { nodes, edges, setGraph } = useReel.getState()
  const hidden = new Set([group, ...pairs.flat()])
  setGraph(nodes.map((n) => (hidden.has(n.id) ? { ...n, hidden: true, selected: false } : n)), edges)
  return pairs
}

export async function stitchGraph(files: string[]): Promise<Built> {
  const dims = await Promise.all(files.map(videoDims))
  const [width, height] = dims[0]
  const graph: PromptGraph = {
    c: { class_type: 'ConcatenateVideo', inputs: { codec: 'auto' } },
    s: { class_type: 'SaveVideo', inputs: { video: ['c', 0], filename_prefix: 'comfyreel/long', format: 'auto', codec: 'auto' } },
  }
  const uniform = dims.every(([w, h]) => w === width && h === height)
  files.forEach((file, i) => {
    graph[`l${i}`] = { class_type: 'LoadVideo', inputs: { file: annotated(file) } }
    if (uniform) return void (graph.c.inputs[`videos.video${i}`] = [`l${i}`, 0])
    Object.assign(graph, {
      [`g${i}`]: { class_type: 'GetVideoComponents', inputs: { video: [`l${i}`, 0] } },
      [`r${i}`]: { class_type: 'ImageScale', inputs: { image: [`g${i}`, 0], upscale_method: 'lanczos', width, height, crop: 'center' } },
      [`v${i}`]: { class_type: 'CreateVideo', inputs: { images: [`r${i}`, 0], audio: [`g${i}`, 1], fps: [`g${i}`, 2] } },
    })
    graph.c.inputs[`videos.video${i}`] = [`v${i}`, 0]
  })
  return { graph, result: 's' }
}

const done = (n?: ReelNode) => !!n && !!currentOutput(n) && !n.data.job

const failed = (n?: ReelNode) => !n || (!!n.data.error && !n.data.job)

function drop(id: string) {
  const group = longGroup(id)
  const { nodes, edges, setGraph } = useReel.getState()
  const gone = new Set(nodes.filter((n) => n.id === group?.id || (group && n.parentId === group.id)).map((n) => n.id))
  for (const n of nodes) if (gone.has(n.id) && n.data.job) void interrupt(n.data.job.id)
  setGraph(nodes.filter((n) => !gone.has(n.id)), edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)))
}

function pump(id: string, job: string): Promise<boolean> {
  const started = new Set<string>()
  let shown = -1
  return new Promise((resolve) => {
    const check = () => {
      const owner = nodeById(id)
      if (owner?.data.job?.id !== job) {
        stop()
        if (!owner) drop(id)
        return resolve(false)
      }
      const pairs = pairsOf(owner)
      const nodes = pairs.map(([f, v]) => [nodeById(f), nodeById(v)] as const)
      if (nodes.some(([f, v]) => failed(v) || (failed(f) && !done(v)))) {
        stop()
        return resolve(false)
      }
      const finished = nodes.filter(([, v]) => done(v)).length + nodes.filter(([f]) => done(f)).length
      if (finished !== shown) {
        shown = finished
        useReel.getState().setProgress(job, (0.95 * finished) / (2 * nodes.length))
      }
      if (nodes.every(([, v]) => done(v))) {
        stop()
        return resolve(true)
      }
      for (const [f, v] of nodes) {
        const next = !done(f) ? f! : !currentOutput(v!) ? v! : null
        if (!next || next.data.job || started.has(next.id)) continue
        started.add(next.id)
        void run(next.id)
      }
    }
    const stop = useReel.subscribe(check)
    check()
  })
}

async function finish(id: string, job: string) {
  const ok = await pump(id, job)
  const node = nodeById(id)
  useReel.getState().setProgress(job, null)
  if (node?.data.job?.id !== job) return
  if (!ok) return useReel.getState().patch(id, { job: null, error: t('long.failed') })
  await runBuilt(id, await stitchGraph(pairsOf(node).map(([, v]) => currentOutput(nodeById(v)!)!)))
}

const locked = (job: string, fn: () => Promise<void>, ifAvailable = false) => (navigator.locks
  ? navigator.locks.request(`comfyreel-job-${job}`, { ifAvailable }, (lock) => (lock ? fn() : undefined))
  : fn())

async function runLong(id: string) {
  const { patch } = useReel.getState()
  const job = { id: `${LONG_JOB}${shortId()}`, started: Date.now(), result: '' }
  const old = longGroup(id)
  if (old) drop(id)
  patch(id, { job, error: '', long: undefined, genKey: inputKey(nodeById(id)!) })
  await locked(job.id, async () => {
    try {
      const plan = await planLong(kindNode(id, 'video')!)
      const node = kindNode(id, 'video')
      if (node?.data.job?.id !== job.id) return
      patch(id, { long: expand(node, plan) })
      await finish(id, job.id)
    } catch (e) {
      if (nodeById(id)?.data.job?.id === job.id) patch(id, { job: null, error: e instanceof Error ? e.message : String(e) })
    }
  })
}

function resumeLong(node: ReelNode) {
  const job = node.data.job!.id
  void locked(job, async () => {
    if (pairsOf(node).length) await finish(node.id, job)
    else useReel.getState().patch(node.id, { job: null })
  }, true)
}

function stopLong(node: ReelNode) {
  for (const [f, v] of pairsOf(node)) for (const s of [f, v]) if (nodeById(s)?.data.job) void cancel(s)
}

function sweepLong() {
  const { nodes } = useReel.getState()
  for (const g of nodes) {
    const owner = g.type === 'group' && g.hidden && g.data.scriptRef?.endsWith(':long') ? g.data.scriptRef.slice(0, -5) : null
    if (owner && !nodeById(owner)) drop(owner)
  }
}

export const LONG_JOBS: JobKind = {
  prefix: LONG_JOB,
  owns: (node) => node.type === 'video' && !node.data.op && node.data.settings.mode === 'long',
  run: runLong,
  stop: stopLong,
  resume: resumeLong,
  sweep: sweepLong,
}

export function showProcess(id: string): boolean {
  const group = longGroup(id)
  if (!group) return false
  const { nodes, edges, setGraph } = useReel.getState()
  setGraph(nodes.map((n) => (n.id === group.id || n.parentId === group.id ? { ...n, hidden: false } : n)), edges)
  focusOn([group.id])
  return true
}

export const longSettings = { mode: 'long' as const, ratio: AUTO_RATIO, resolution: '720p', count: 1 }

export async function longPreset(node: ReelNode) {
  useReel.getState().patch(node.id, { model: modelsFor('video')[0].id, settings: { ...node.data.settings, ...longSettings, duration: LONG_RANGE.max } })
  const { nodes, edges, setGraph } = useReel.getState()
  setGraph(nodes.map((n) => ({ ...n, selected: n.id === node.id })), edges)
}
