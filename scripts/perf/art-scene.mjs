import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const MEDIA = arg('media')
const COUNT = Number(arg('nodes', '100'))
const SUBFOLDER = arg('subfolder', 'comfyreel')

let seed = 1234567
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

function dims(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' })
    const [w, h] = out.trim().split('x').map(Number)
    return w && h ? [w, h] : [1280, 720]
  } catch {
    return [1280, 720]
  }
}

const list = (ext) => readdirSync(MEDIA).filter((f) => ext.test(f)).sort().map((f) => ({ name: f, src: `/api/view?${new URLSearchParams({ filename: f, subfolder: SUBFOLDER, type: 'output' })}`, size: dims(join(MEDIA, f)) }))
const images = list(/\.(png|jpe?g|webp)$/i)
const videos = list(/\.(mp4|webm)$/i)

const cols = Math.max(4, Math.ceil(Math.sqrt(COUNT * 1.2)))
const assets = []
const shapes = []
for (let i = 0; i < COUNT; i++) {
  const x = (i % cols) * 700
  const y = Math.floor(i / cols) * 760
  const r = rand()
  if (r < 0.5) {
    const m = images[i % images.length]
    const id = `asset:perfi${i}`
    assets.push({ id, typeName: 'asset', type: 'image', props: { name: m.name, src: m.src, w: m.size[0], h: m.size[1], mimeType: 'image/png', isAnimated: false }, meta: {} })
    const w = Math.min(622, Math.round(350 * Math.max(1, m.size[0] / m.size[1])))
    shapes.push({ type: 'image', x, y, props: { assetId: id, w, h: Math.round((w * m.size[1]) / m.size[0]) } })
  } else if (r < 0.75) {
    const m = videos[i % videos.length]
    const id = `asset:perfv${i}`
    assets.push({ id, typeName: 'asset', type: 'video', props: { name: m.name, src: m.src, w: m.size[0], h: m.size[1], mimeType: 'video/mp4', isAnimated: true }, meta: {} })
    const w = Math.min(622, Math.round(350 * Math.max(1, m.size[0] / m.size[1])))
    shapes.push({ type: 'video', x, y, props: { assetId: id, w, h: Math.round((w * m.size[1]) / m.size[0]) } })
  } else if (r < 0.87) {
    shapes.push({ type: 'generator', x, y, props: { w: 350, h: 350, prompt: `a test prompt ${i}` } })
  } else {
    shapes.push({ type: 'ca-text', x, y, props: { text: `Scene ${i}: a courier in a red coat runs across a rainy bridge at dusk.`, size: 40, color: '#dddddd' } })
  }
}
console.log(JSON.stringify({ assets, shapes }))
