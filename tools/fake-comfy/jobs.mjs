import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { join } from 'node:path'

import { probe } from './media.mjs'
import { annotatedFiles } from './infer.mjs'
import { planOutputs } from './plan.mjs'
import { validatePrompt } from './validate.mjs'

const EXT = { image: 'png', video: 'mp4', audio: 'flac', glb: 'glb' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const colorOf = (text) => {
  let h = 0
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  const f = (n) => {
    const k = (n + hue / 30) % 12
    return Math.round(255 * (0.42 - 0.22 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return `0x${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b }

// a small PNG that settles from noise into the job colour as sampling goes on, like a latent preview
function previewPng(t, color, size = 64) {
  const rgb = [16, 8, 0].map((s) => (Number(color) >> s) & 255)
  const rows = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 3; c++) rows[y * (size * 3 + 1) + 1 + x * 3 + c] = Math.round(Math.random() * 255 * (1 - t) + rgb[c] * t * (0.6 + 0.4 * y / size))
    }
  }
  const chunk = (type, data) => Buffer.concat([u32(data.length), Buffer.from(type), data, u32(crc32(Buffer.concat([Buffer.from(type), data])))])
  const head = Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

export function createJobs({ info, dirs, media, sockets, logDir }) {
  const queue = []
  const running = new Map()
  const history = new Map()
  const log = []
  const counters = new Map()
  const control = { runMs: 300, pendingMs: 120, concurrency: 2, fail: [], hold: [], previews: false }
  let number = 0
  let seq = 0
  mkdirSync(logDir, { recursive: true })

  const pathOf = (annotated) => {
    const m = /^(.*) \[(input|output|temp)\]$/.exec(annotated)
    const [rel, type] = m ? [m[1], m[2]] : [annotated, 'input']
    return join(dirs[type], ...rel.split('/'))
  }
  const hasFile = (value) => existsSync(pathOf(value))

  function nextName(dir, name, ext) {
    const key = join(dir, name)
    if (!counters.has(key)) {
      const used = existsSync(dir) ? readdirSync(dir).map((f) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_(\\d{5})_`).exec(f)?.[1]).filter(Boolean).map(Number) : []
      counters.set(key, used.length ? Math.max(...used) : 0)
    }
    const n = counters.get(key) + 1
    counters.set(key, n)
    return `${name}_${String(n).padStart(5, '0')}_.${ext}`
  }

  const matches = (rule, job) => {
    const classes = Object.values(job.graph).map((n) => n.class_type)
    return !rule.match || classes.includes(rule.match) || JSON.stringify(job.graph).includes(rule.match)
  }

  function record(job) {
    const entry = { seq: job.seq, id: job.id, number: job.number, time: job.time, client_id: job.clientId, classes: [...new Set(Object.values(job.graph).map((n) => n.class_type))], prompt: job.graph, error: job.error ?? null, outputs: job.outputs ?? null, status: job.status, planned: job.planned ?? null }
    const at = log.findIndex((e) => e.id === job.id)
    if (at >= 0) log[at] = entry
    else log.push(entry)
    writeFileSync(join(logDir, `${String(job.seq).padStart(4, '0')}-${job.id}.json`), JSON.stringify(entry, null, 1))
  }

  function submit(graph, clientId, extra) {
    const invalid = validatePrompt(graph, { info, hasFile })
    const job = { seq: ++seq, id: randomUUID(), number: number++, time: Date.now(), graph, clientId, extra, status: 'pending' }
    if (invalid) {
      job.status = 'rejected'
      job.error = invalid
      record(job)
      return { status: 400, body: invalid }
    }
    queue.push(job)
    record(job)
    broadcastStatus()
    setTimeout(pump, control.pendingMs)
    return { status: 200, body: { prompt_id: job.id, number: job.number, node_errors: {} } }
  }

  const queueEntry = (job) => [job.number, job.id, job.graph, job.extra ?? {}, Object.keys(job.graph).filter((k) => info[job.graph[k].class_type]?.output_node)]
  const remaining = () => queue.length + running.size
  const broadcastStatus = () => sockets.broadcast('status', { status: { exec_info: { queue_remaining: remaining() } } })

  function pump() {
    while (running.size < control.concurrency && queue.length) {
      const job = queue.shift()
      running.set(job.id, job)
      job.status = 'running'
      void execute(job)
    }
  }

  async function execute(job) {
    const pid = job.id
    const emit = (type, data) => sockets.broadcast(type, { ...data, prompt_id: pid, timestamp: Date.now() })
    const messages = []
    const note = (type, data) => {
      messages.push([type, { ...data, prompt_id: pid, timestamp: Date.now() }])
      emit(type, data)
    }
    try {
      note('execution_start', {})
      note('execution_cached', { nodes: [] })
      const ids = Object.keys(job.graph)
      const sampler = ids.find((k) => /Sampler|Generate|TTS|Kokoro|CosyVoice|Detect|Inference/.test(job.graph[k].class_type)) ?? ids[0]
      emit('executing', { node: ids[0], display_node: ids[0] })
      emit('executing', { node: sampler, display_node: sampler })
      const steps = 4
      for (let i = 1; i <= steps; i++) {
        await sleep(control.runMs / steps)
        if (job.aborted) throw Object.assign(new Error('interrupted'), { interrupted: true })
        emit('progress', { value: i, max: steps, node: sampler })
        // ComfyUI's legacy PREVIEW_IMAGE frame: event 1, image type 2 (PNG), the image
        if (control.previews) sockets.broadcastBytes(Buffer.concat([u32(1), u32(2), previewPng(i / steps, colorOf(pid))]))
        emit('progress_state', { nodes: Object.fromEntries(ids.slice(0, Math.ceil(ids.length * i / steps)).map((k) => [k, { value: 1, max: 1, state: 'finished', node_id: k, prompt_id: pid, display_node_id: k, parent_node_id: null, real_node_id: k }])) })
      }
      while (control.hold.some((r) => matches(r, job)) && !job.released) {
        await sleep(50)
        if (job.aborted) throw Object.assign(new Error('interrupted'), { interrupted: true })
      }
      const failure = control.fail.find((r) => matches(r, job))
      if (failure) {
        if (failure.once) control.fail = control.fail.filter((r) => r !== failure)
        throw Object.assign(new Error(failure.message ?? 'fake failure'), { node: sampler })
      }
      const probes = {}
      for (const file of annotatedFiles(job.graph)) {
        if (!hasFile(file)) continue
        try { probes[file] = { ...await probe(pathOf(file)), path: pathOf(file) } } catch { /* not media */ }
      }
      const { plans } = planOutputs(job.graph, { info, probes })
      job.planned = plans
      const outputs = {}
      for (const plan of plans) {
        if (!plan.key) continue
        if (plan.key === 'text') {
          outputs[plan.id] = { text: [plan.text] }
        } else {
          const items = []
          for (const spec of plan.files) {
            const dir = join(dirs[spec.type], ...spec.subfolder.split('/').filter(Boolean))
            mkdirSync(dir, { recursive: true })
            const filename = nextName(dir, spec.name, EXT[spec.kind])
            await media.make({ ...spec, color: colorOf(pid + (spec.index ?? 0)) }, join(dir, filename))
            items.push({ filename, subfolder: spec.subfolder, type: spec.type, ...(plan.key === 'gifs' ? { format: spec.format, frame_rate: spec.fps, workflow: '', fullpath: join(dir, filename) } : {}) })
          }
          outputs[plan.id] = { [plan.key]: items, ...(plan.animated ? { animated: [true] } : {}) }
        }
        emit('executed', { node: plan.id, display_node: plan.id, output: outputs[plan.id] })
      }
      job.outputs = outputs
      note('execution_success', {})
      emit('executing', { node: null })
      job.status = 'success'
      history.set(pid, { prompt: queueEntry(job), outputs, status: { status_str: 'success', completed: true, messages }, meta: {} })
    } catch (e) {
      if (e.interrupted) {
        note('execution_interrupted', { node_id: '', node_type: '', executed: [] })
        job.status = 'interrupted'
      } else {
        const node = e.node ?? Object.keys(job.graph)[0]
        note('execution_error', { node_id: node, node_type: job.graph[node]?.class_type, executed: [], exception_message: e.message, exception_type: 'FakeError', traceback: [String(e.stack ?? e)], current_inputs: {}, current_outputs: {} })
        job.status = 'error'
        job.error = { message: e.message }
      }
      emit('executing', { node: null })
      history.set(pid, { prompt: queueEntry(job), outputs: {}, status: { status_str: 'error', completed: false, messages }, meta: {} })
    } finally {
      running.delete(pid)
      record(job)
      broadcastStatus()
      pump()
    }
  }

  function interrupt(promptId) {
    for (const job of running.values()) if (!promptId || job.id === promptId) job.aborted = true
  }

  function deleteQueued(ids) {
    for (const id of ids) {
      const at = queue.findIndex((j) => j.id === id)
      if (at >= 0) {
        const [job] = queue.splice(at, 1)
        job.status = 'deleted'
        record(job)
      }
    }
    broadcastStatus()
  }

  function clearQueue() {
    deleteQueued(queue.map((j) => j.id))
  }

  const queueState = () => ({ queue_running: [...running.values()].map(queueEntry), queue_pending: queue.map(queueEntry) })

  function release(id) {
    for (const job of running.values()) if (!id || job.id === id) job.released = true
  }

  function setControl(next) {
    Object.assign(control, next)
    pump()
    return control
  }

  return { submit, interrupt, deleteQueued, clearQueue, queueState, history, log, release, setControl, control, pathOf, remaining }
}
