import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}

const URL_BASE = arg('url', 'http://127.0.0.1:8250')
const MEDIA = arg('media')
const COUNT = Number(arg('nodes', '100'))
const ID = arg('id', `perf-${COUNT}`)
const SUBFOLDER = arg('subfolder', 'comfyreel')

let seed = 1234567
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = (list) => list[Math.floor(rand() * list.length)]

function dims(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' })
    const [w, h] = out.trim().split('x').map(Number)
    return w && h ? w / h : null
  } catch {
    return null
  }
}

function mediaList(ext) {
  if (!MEDIA) return []
  return readdirSync(MEDIA).filter((f) => ext.test(f)).sort().map((f) => ({
    url: `/api/view?${new URLSearchParams({ filename: f, subfolder: SUBFOLDER, type: 'output' })}`,
    aspect: dims(join(MEDIA, f)),
  }))
}

const images = mediaList(/\.(png|jpe?g|webp)$/i)
const videos = mediaList(/\.(mp4|webm)$/i)

const settings = { ratio: '16:9', quality: 'standard', resolution: '2K', count: 1, duration: 5 }
const base = (name, extra = {}) => ({ name, prompt: '', model: '', settings, outputs: [], current: 0, text: '', job: null, error: '', ...extra })

const LOREM = ['A courier in a red coat runs across a rainy bridge at dusk.', 'Close-up on the lantern; the flame flickers as the train passes.',
  'Wide shot of the snowy valley, smoke rising from the station chimney.', 'She opens the letter, hesitates, and folds it back into the envelope.']

const shots = (n) => Array.from({ length: n }, (_, i) => ({
  number: i + 1, duration: 4 + (i % 4), plot: pick(LOREM), shotSize: pick(['wide', 'medium', 'close']), camera: pick(['static', 'pan', 'push in']),
  lighting: 'warm lantern light against cold moonlight', emotion: 'tense', dialogue: i % 3 ? '' : 'We leave tonight.', audio: 'wind and distant train whistle',
  characters: ['c1'], imagePrompt: pick(LOREM), videoPrompt: pick(LOREM),
}))

const script = () => ({
  title: 'Night train', style: 'cinematic', characters: [{ id: 'c1', name: 'Mara', description: 'courier in a red coat' }],
  scenes: [{ id: 's1', name: 'Station', description: 'snowy mountain station at night' }], shots: shots(6 + Math.floor(rand() * 6)),
})

const nodes = []
const edges = []
const CELL_W = 700
const CELL_H = 760
const cols = Math.max(4, Math.ceil(Math.sqrt(COUNT * 1.2)))
let cell = 0
let serial = 0
const id = (p) => `${p}-perf${String(++serial).padStart(5, '0')}`
const at = () => {
  const c = cell++
  return { x: (c % cols) * CELL_W, y: Math.floor(c / cols) * CELL_H }
}

const mediaNode = (kind, position, parentId) => {
  const list = kind === 'video' ? videos : images
  const m = list.length ? list[serial % list.length] : null
  const empty = rand() < 0.08
  const n = { id: id(kind[0]), type: kind, position, data: base(`${kind} ${serial}`, empty || !m ? {} : { outputs: [m.url], aspect: m.aspect ?? undefined }) }
  if (parentId) n.parentId = parentId
  if (n.data.aspect === undefined) delete n.data.aspect
  return n
}

const plain = (kind, position) => {
  if (kind === 'text') return { id: id('t'), type: 'text', position, data: base(`text ${serial}`, { text: `## Scene ${serial}\n\n${pick(LOREM)} ${pick(LOREM)}\n\n- ${pick(LOREM)}\n- ${pick(LOREM)}` }) }
  if (kind === 'script') return { id: id('s'), type: 'script', position, data: base(`script ${serial}`, { model: 'gemma4-e4b', script: script() }) }
  if (kind === 'memo') return { id: id('m'), type: 'memo', position, data: base(`memo ${serial}`, { text: pick(LOREM) }) }
  return mediaNode(kind, position)
}

const MIX = [['image', 0.45], ['video', 0.2], ['text', 0.17], ['script', 0.1], ['memo', 0.08]]
const kindFor = () => {
  let r = rand()
  for (const [k, p] of MIX) if ((r -= p) < 0) return k
  return 'image'
}

const groups = Math.round(COUNT / 13)
let left = COUNT
for (let g = 0; g < groups && left >= 4; g++) {
  if (cell % cols > cols - 3) cell += cols - (cell % cols)
  const position = at()
  cell += 2
  const gid = id('g')
  nodes.push({ id: gid, type: 'group', position: { x: position.x, y: position.y }, style: { width: CELL_W * 3 - 80, height: CELL_H - 80 }, data: base(`group ${g + 1}`) })
  for (let i = 0; i < 3; i++) nodes.push(mediaNode(rand() < 0.6 ? 'image' : 'video', { x: 30 + i * CELL_W, y: 60 }, gid))
  left -= 4
}
for (; left > 0; left--) nodes.push(plain(kindFor(), at()))

const linkable = nodes.filter((n) => n.type !== 'group')
const seen = new Set()
const link = (a, b) => {
  if (a.id === b.id || seen.has(`${a.id}>${b.id}`)) return
  seen.add(`${a.id}>${b.id}`)
  edges.push({ id: `e-${a.id}-${b.id}`, source: a.id, target: b.id })
}
for (let i = 1; i < linkable.length; i++) {
  link(linkable[i - 1], linkable[i])
  if (rand() < 0.35) link(linkable[Math.max(0, i - 1 - Math.floor(rand() * 6))], linkable[i])
}

const project = { name: `Perf ${COUNT}`, nodes, edges, viewport: { x: 40, y: 80, zoom: 0.6 } }
const put = async (rev) => fetch(`${URL_BASE}/comfyreel/projects/${encodeURIComponent(ID)}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project, base: rev }),
})
const current = await fetch(`${URL_BASE}/comfyreel/projects`).then((r) => r.json()).then((j) => j.projects.find((p) => p.id === ID))
let res = await put(current?.rev ?? 0)
if (res.status === 409) res = await put((await res.json()).rev)
if (!res.ok) throw new Error(`save failed: ${res.status} ${await res.text()}`)
const kinds = Object.entries(nodes.reduce((a, n) => ({ ...a, [n.type]: (a[n.type] ?? 0) + 1 }), {})).map(([k, v]) => `${k}=${v}`).join(' ')
console.log(JSON.stringify({ id: ID, nodes: nodes.length, edges: edges.length, kinds, images: images.length, videos: videos.length, bytes: JSON.stringify(project).length }))
