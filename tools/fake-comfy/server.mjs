import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

import { createJobs } from './jobs.mjs'
import { createLlm } from './llm.mjs'
import { createMedia } from './media.mjs'
import { createSockets } from './ws.mjs'

const HERE = import.meta.dirname
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.flac': 'audio/flac', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.json': 'application/json' }
const MODEL_FOLDERS = {
  diffusion_models: ['UNETLoader', 'unet_name'],
  checkpoints: ['CheckpointLoaderSimple', 'ckpt_name'],
  loras: ['LoraLoaderModelOnly', 'lora_name'],
  vae: ['VAELoader', 'vae_name'],
  text_encoders: ['CLIPLoader', 'clip_name'],
  upscale_models: ['UpscaleModelLoader', 'model_name'],
}

export function loadInfo(file = join(HERE, 'object_info.json.gz')) {
  const raw = file.endsWith('.gz') ? gunzipSync(readFileSync(file)) : readFileSync(file)
  const info = JSON.parse(raw.toString('utf8'))
  const extra = join(HERE, 'extra_object_info.json')
  if (existsSync(extra)) Object.assign(info, JSON.parse(readFileSync(extra, 'utf8')))
  return info
}

const comboOf = (info, cls, input) => {
  const spec = info[cls]?.input?.required?.[input] ?? info[cls]?.input?.optional?.[input]
  return (Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options) ?? []
}

function json(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  res.end(text)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  return Buffer.concat(chunks)
}

async function jsonBody(req) {
  const raw = await readBody(req)
  if (!raw.length) return {}
  return JSON.parse(raw.toString('utf8'))
}

function serveFile(req, res, path) {
  if (!existsSync(path) || !statSync(path).isFile()) return json(res, 404, { error: 'not found' })
  const size = statSync(path).size
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
  if (range) {
    const start = range[1] ? Number(range[1]) : 0
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 })
    return createReadStream(path, { start, end }).pipe(res)
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' })
  createReadStream(path).pipe(res)
}

export function startFake({ port = 8262, host = '0.0.0.0', root, objectInfo } = {}) {
  const base = resolve(root ?? join(process.cwd(), '.fake-comfy'))
  const dirs = { input: join(base, 'input'), output: join(base, 'output'), temp: join(base, 'temp') }
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true })
  const info = loadInfo(objectInfo)
  const infoText = JSON.stringify(info)
  const sockets = createSockets()
  const media = createMedia(join(base, 'work'))
  const jobs = createJobs({ info, dirs, media, sockets, logDir: join(base, 'log') })
  const llm = createLlm()

  async function upload(req, res) {
    const raw = await readBody(req)
    const form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: raw }).formData()
    const file = form.get('image')
    if (!file || typeof file === 'string') return json(res, 400, { error: 'no image' })
    const type = String(form.get('type') || 'input')
    const subfolder = String(form.get('subfolder') || '').replace(/\\/g, '/')
    const overwrite = String(form.get('overwrite') || '') === 'true'
    const dir = join(dirs[type] ?? dirs.input, ...subfolder.split('/').filter(Boolean))
    mkdirSync(dir, { recursive: true })
    let name = file.name.replace(/[\\/]/g, '_')
    const stem = name.replace(/\.[^.]*$/, '')
    const ext = extname(name)
    for (let i = 1; !overwrite && existsSync(join(dir, name)); i++) name = `${stem} (${i})${ext}`
    writeFileSync(join(dir, name), Buffer.from(await file.arrayBuffer()))
    return json(res, 200, { name, subfolder, type })
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://x')
    const path = url.pathname.replace(/^\/api(?=\/)/, '')
    const m = req.method
    if (m === 'OPTIONS') return json(res, 200, {})
    if (path === '/object_info' && m === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(infoText)
    }
    if (path.startsWith('/object_info/') && m === 'GET') {
      const cls = decodeURIComponent(path.slice('/object_info/'.length))
      return json(res, 200, info[cls] ? { [cls]: info[cls] } : {})
    }
    if (path === '/prompt' && m === 'POST') {
      const body = await jsonBody(req)
      const out = jobs.submit(body.prompt, body.client_id, body.extra_data)
      return json(res, out.status, out.body)
    }
    if (path === '/prompt' && m === 'GET') return json(res, 200, { exec_info: { queue_remaining: jobs.remaining() } })
    if (path === '/queue' && m === 'GET') return json(res, 200, jobs.queueState())
    if (path === '/queue' && m === 'POST') {
      const body = await jsonBody(req)
      if (body.clear) jobs.clearQueue()
      if (body.delete) jobs.deleteQueued(body.delete)
      return json(res, 200, {})
    }
    if (path === '/interrupt' && m === 'POST') {
      const body = await jsonBody(req).catch(() => ({}))
      jobs.interrupt(body.prompt_id)
      return json(res, 200, {})
    }
    if (path === '/history' && m === 'GET') return json(res, 200, Object.fromEntries(jobs.history))
    if (path === '/history' && m === 'POST') {
      const body = await jsonBody(req)
      if (body.clear) jobs.history.clear()
      for (const id of body.delete ?? []) jobs.history.delete(id)
      return json(res, 200, {})
    }
    if (path.startsWith('/history/') && m === 'GET') {
      const id = decodeURIComponent(path.slice('/history/'.length))
      return json(res, 200, jobs.history.has(id) ? { [id]: jobs.history.get(id) } : {})
    }
    if ((path === '/upload/image' || path === '/upload/mask') && m === 'POST') return upload(req, res)
    if (path === '/view' && m === 'GET') {
      const type = url.searchParams.get('type') || 'output'
      const rel = [url.searchParams.get('subfolder') || '', url.searchParams.get('filename') || ''].filter(Boolean).join('/')
      const file = resolve(dirs[type] ?? dirs.output, rel)
      if (!file.startsWith(dirs[type] ?? dirs.output)) return json(res, 403, { error: 'outside' })
      return serveFile(req, res, file)
    }
    if (path === '/models' && m === 'GET') return json(res, 200, Object.keys(MODEL_FOLDERS))
    if (path.startsWith('/models/') && m === 'GET') {
      const [cls, input] = MODEL_FOLDERS[path.slice('/models/'.length)] ?? []
      return json(res, 200, cls ? comboOf(info, cls, input) : [])
    }
    if (path === '/system_stats') return json(res, 200, { system: { os: process.platform, comfyui_version: 'fake-comfy', python_version: 'none', embedded_python: false, ram_total: 0, ram_free: 0, argv: ['fake-comfy'] }, devices: [{ name: 'fake', type: 'cpu', index: 0, vram_total: 0, vram_free: 0, torch_vram_total: 0, torch_vram_free: 0 }] })
    if (path === '/embeddings' || path === '/extensions') return json(res, 200, [])
    if (path === '/features') return json(res, 200, { supports_preview_metadata: false })
    if (path === '/v1/models' && m === 'GET') return json(res, 200, llm.models())
    if (path === '/v1/chat/completions' && m === 'POST') return json(res, 200, llm.complete(await jsonBody(req)))
    if (path === '/fake/health') return json(res, 200, { ok: true, queue: jobs.remaining(), sockets: sockets.count() })
    if (path === '/fake/log' && m === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0)
      return json(res, 200, jobs.log.filter((e) => e.seq > since))
    }
    if (path === '/fake/control' && m === 'POST') return json(res, 200, jobs.setControl(await jsonBody(req)))
    if (path === '/fake/control' && m === 'GET') return json(res, 200, jobs.control)
    if (path === '/fake/release' && m === 'POST') {
      jobs.release((await jsonBody(req)).id)
      return json(res, 200, {})
    }
    if (path === '/fake/llm/rules' && m === 'POST') {
      const body = await jsonBody(req)
      llm.setRules(body.rules ?? [], Boolean(body.append))
      return json(res, 200, { rules: llm.rules().length })
    }
    if (path === '/fake/llm/log' && m === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0)
      return json(res, 200, llm.log.slice(since))
    }
    return json(res, 404, { error: `fake-comfy has no route ${m} ${path}` })
  }

  const server = createServer((req, res) => {
    route(req, res).catch((e) => {
      if (!res.headersSent) json(res, 500, { error: String(e?.message ?? e) })
    })
  })
  server.on('upgrade', (req, socket) => {
    if (new URL(req.url, 'http://x').pathname.replace(/^\/api/, '') !== '/ws') return socket.destroy()
    const client = sockets.accept(req, socket)
    if (client) sockets.send(client, 'status', { status: { exec_info: { queue_remaining: jobs.remaining() } }, sid: client.id })
  })
  return new Promise((done) => server.listen(port, host, () => done({
    port,
    dirs,
    close: () => new Promise((r) => { sockets.closeAll(); server.close(() => r()) }),
  })))
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(HERE, 'server.mjs')) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '8262' }, host: { type: 'string', default: '0.0.0.0' }, root: { type: 'string' }, 'object-info': { type: 'string' } } })
  const fake = await startFake({ port: Number(values.port), host: values.host, root: values.root, objectInfo: values['object-info'] })
  mkdirSync(dirname(fake.dirs.input), { recursive: true })
  console.log(`fake-comfy listening on ${values.host}:${fake.port}, files in ${dirname(fake.dirs.input)}`)
}
