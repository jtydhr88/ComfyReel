import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { openPage, sleep } from './cdp.mjs'
import { traced } from './trace.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const flag = (name) => process.argv.includes(`--${name}`)

const PORT = Number(arg('port', '9343'))
const URL_BASE = arg('url', 'http://127.0.0.1:8250')
const MEDIA = arg('media', '')
const SIZES = arg('nodes', '20,100').split(',').map(Number)
const RUNS = Number(arg('runs', '3'))
const ONLY = arg('only', 'pan,zoom,drag,box,multidrag,farpan').split(',')
const PROBE = readFileSync(join(HERE, 'probe.js'), 'utf8')
const APP_NAME = arg('app', 'comfyreel')

const APP = {
  comfyreel: {
    pane: `el.classList.contains('react-flow__pane')`,
    multiKey: { key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: 2 },
    grab: `n.contains(el) && !el.closest('.nodrag, button, input, video, [contenteditable]')`,
    nodes: (selected) => `[...document.querySelectorAll('.react-flow__node${selected ? '.selected' : ''}:not(.react-flow__node-group)')]`,
    selected: `document.querySelectorAll('.react-flow__node.selected').length`,
    count: `document.querySelectorAll('.react-flow__node').length`,
    titles: `[...document.querySelectorAll('.react-flow__node:not(.react-flow__node-group) .cr-node-title span')]`,
  },
  comfyart: {
    pane: `el.classList.contains('tl-background')`,
    grab: `!!el.closest('.tl-canvas')`,
    multiKey: { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 },
    nodes: (selected) => selected ? `__ed.getSelectedShapeIds().map((id) => document.getElementById(id)).filter(Boolean)` : `[...document.querySelectorAll('.tl-shape')]`,
    selected: `__ed.getSelectedShapeIds().length`,
    count: `document.querySelectorAll('.tl-shape').length`,
    titles: `[...document.querySelectorAll('.tl-shape')]`,
  },
}[APP_NAME]

const pct = (list, p) => {
  if (!list.length) return 0
  const s = [...list].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
const median = (list) => pct(list, 50)
const r1 = (v) => Math.round(v * 10) / 10

async function cpuLoad() {
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Processor).LoadPercentage'], { encoding: 'utf8' })
    return Number(out.trim().split(/\s+/)[0])
  } catch {
    return loadavg()[0] / cpus().length
  }
}

async function metrics(cdp) {
  const { metrics: m } = await cdp.send('Performance.getMetrics')
  return Object.fromEntries(m.map((x) => [x.name, x.value]))
}

const mouse = (cdp, type, x, y, extra = {}) => cdp.send('Input.dispatchMouseEvent', { type, x, y, ...extra })
const STEP_MS = 8

async function dragPath(cdp, points, button = 'left') {
  const buttons = button === 'middle' ? 4 : 1
  const [x0, y0] = points[0]
  await mouse(cdp, 'mouseMoved', x0, y0)
  await mouse(cdp, 'mousePressed', x0, y0, { button, buttons, clickCount: 1 })
  for (const [x, y] of points.slice(1)) {
    await mouse(cdp, 'mouseMoved', x, y, { button, buttons })
    await sleep(STEP_MS)
  }
  const [x1, y1] = points[points.length - 1]
  await mouse(cdp, 'mouseReleased', x1, y1, { button, buttons: 0, clickCount: 1 })
}

const loop = (cx, cy, rx, ry, steps) => Array.from({ length: steps + 1 }, (_, i) => {
  const a = (i / steps) * Math.PI * 2
  return [cx + rx * Math.sin(a), cy + ry * Math.sin(2 * a) / 2]
})
const line = (x0, y0, x1, y1, steps) => Array.from({ length: steps + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps])

async function emptySpot(cdp) {
  return cdp.evaluate(`(() => {
    const W = innerWidth, H = innerHeight
    for (let y = H * 0.5; y < H * 0.85; y += 17) for (let x = W * 0.3; x < W * 0.7; x += 23) {
      const el = document.elementFromPoint(x, y)
      if (el && (${APP.pane})) return [x, y]
    }
    for (let y = 80; y < H - 80; y += 13) for (let x = 80; x < W - 80; x += 19) {
      const el = document.elementFromPoint(x, y)
      if (el && (${APP.pane})) return [x, y]
    }
    return null
  })()`)
}

async function grabPoint(cdp, selectedOnly) {
  return cdp.evaluate(`(() => {
    const W = innerWidth, H = innerHeight
    const nodes = ${APP.nodes(selectedOnly)}
    const pts = nodes.map((n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, n] })
      .filter(([x, y]) => x > 200 && y > 160 && x < W - 300 && y < H - 200)
      .sort((a, b) => Math.hypot(a[0] - W / 2, a[1] - H / 2) - Math.hypot(b[0] - W / 2, b[1] - H / 2))
    for (const [x, y, n] of pts) {
      const title = n.querySelector('.cr-node-title span')?.getBoundingClientRect()
      const tries = [[x, y], [x, y - 40], [x - 40, y], [x + 40, y + 40]]
      if (title) tries.push([title.left + 4, title.top + title.height / 2])
      for (const [px, py] of tries) {
        const el = document.elementFromPoint(px, py)
        if (el && (${APP.grab})) return [px, py]
      }
    }
    return null
  })()`)
}

const SCENARIOS = {
  pan: async (cdp) => {
    const p = await emptySpot(cdp)
    if (!p) throw new Error('no empty pane spot for panning')
    await dragPath(cdp, loop(p[0], p[1], 260, 180, 250), 'middle')
  },
  zoom: async (cdp) => {
    const [x, y] = [800, 500]
    for (let i = 0; i < 120; i++) {
      const deltaY = i < 30 || i >= 90 ? 40 : -40
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers: 2 })
      await sleep(STEP_MS * 2)
    }
  },
  drag: async (cdp) => {
    const p = await grabPoint(cdp, false)
    if (!p) throw new Error('no draggable node in view')
    await dragPath(cdp, [p, ...loop(p[0], p[1], 220, 160, 200).slice(1)], 'left')
  },
  box: async (cdp) => {
    const p = await emptySpot(cdp)
    if (!p) throw new Error('no empty pane spot for box select')
    const { w, h } = await cdp.evaluate('({ w: innerWidth, h: innerHeight })')
    const [x0, y0] = [p[0] > w / 2 ? 40 : w - 40, p[1] > h / 2 ? 70 : h - 120]
    await dragPath(cdp, [p, ...line(p[0], p[1], x0, y0, 160).slice(1)], 'left')
  },
  farpan: async (cdp) => SCENARIOS.pan(cdp),
  multidrag: async (cdp) => {
    const count = await cdp.evaluate(APP.selected)
    const p = await grabPoint(cdp, true)
    if (!p || count < 2) throw new Error(`multi drag needs a selection (selected=${count})`)
    await dragPath(cdp, [p, ...loop(p[0], p[1], 200, 140, 200).slice(1)], 'left')
  },
}

async function zoomOut(cdp) {
  for (let i = 0; i < 14; i++) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 500, deltaX: 0, deltaY: 100, modifiers: 2 })
    await sleep(60)
  }
  await sleep(1500)
}

async function prepareMulti(cdp) {
    const count = await cdp.evaluate(APP.selected)
    if (count < 3) {
      const pts = await cdp.evaluate(`${APP.titles}.map((s) => s.getBoundingClientRect())
        .filter((r) => r.top > 120 && r.left > 60 && r.bottom < innerHeight - 140 && r.right < innerWidth - 60).slice(0, 5).map((r) => [r.left + 6, r.top + r.height / 2])`)
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...APP.multiKey })
      for (const [x, y] of pts) {
        await mouse(cdp, 'mouseMoved', x, y)
        await mouse(cdp, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1, modifiers: APP.multiKey.modifiers })
        await mouse(cdp, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1, modifiers: APP.multiKey.modifiers })
        await sleep(120)
      }
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...APP.multiKey, modifiers: 0 })
    }
}

async function settle(cdp, expected, timeout = 90000) {
  const t0 = Date.now()
  let first = 0
  let last = -1
  let stableSince = Date.now()
  while (Date.now() - t0 < timeout) {
    const s = await cdp.evaluate(`({ n: ${APP.count}, imgs: [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return !i.complete && r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }).length })`)
    if (!first && s.n > 0) first = Date.now() - t0
    if (s.n !== last) { last = s.n; stableSince = Date.now() }
    if (s.n > 0 && s.imgs === 0 && Date.now() - stableSince > 1500 && (expected === 0 || s.n >= Math.min(expected, 1))) break
    await sleep(250)
  }
  return { first, settled: Date.now() - t0, dom: last }
}

const artProjects = new Map()

async function editorReady(cdp) {
  for (let i = 0; i < 240; i++) {
    const ok = await cdp.evaluate(`(() => {
      const el = document.querySelector('.tl-canvas')
      if (!el) return false
      let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))]
      while (f) { const v = f.memoizedProps?.value; if (v && typeof v === 'object' && typeof v.getCamera === 'function') { window.__ed = v; return true } f = f.return }
      return false
    })()`)
    if (ok) return
    await sleep(250)
  }
  throw new Error('tldraw editor not found')
}

async function openArt(cdp, size) {
  if (!artProjects.has(size)) {
    const id = `perf-art-${size}-${Date.now()}`
    const scene = execFileSync(process.execPath, [join(HERE, 'art-scene.mjs'), '--media', MEDIA, '--nodes', String(size)], { encoding: 'utf8', maxBuffer: 64 << 20 })
    await cdp.send('Page.navigate', { url: `${URL_BASE}/comfyart/?project=${id}&new=1` })
    await editorReady(cdp)
    await sleep(1500)
    await cdp.evaluate(`(() => { const s = ${scene}; __ed.run(() => { __ed.createAssets(s.assets); __ed.createShapes(s.shapes) }) })()`)
    await sleep(5000)
    artProjects.set(size, id)
  }
  await cdp.send('Page.navigate', { url: 'about:blank' })
  await sleep(500)
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {})
  const t0 = Date.now()
  await cdp.send('Page.navigate', { url: `${URL_BASE}/comfyart/?project=${artProjects.get(size)}` })
  await editorReady(cdp)
  await cdp.evaluate(`void __ed.setCamera({ x: 40 / 0.6, y: 80 / 0.6, z: 0.6 }, { animation: { duration: 0 } })`)
  return { t0, open: await settle(cdp, size) }
}

async function openReel(cdp, size) {
  execFileSync(process.execPath, [join(HERE, 'scene.mjs'), '--url', URL_BASE, '--media', MEDIA, '--nodes', String(size)], { stdio: 'ignore' })
  await cdp.send('Page.navigate', { url: 'about:blank' })
  await sleep(500)
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {})
  const t0 = Date.now()
  await cdp.send('Page.navigate', { url: `${URL_BASE}/comfyreel/?project=perf-${size}` })
  return { t0, open: await settle(cdp, size) }
}

async function run(cdp, size, walk) {
  const { t0, open } = APP_NAME === 'comfyart' ? await openArt(cdp, size) : await openReel(cdp, size)
  await sleep(1500)
  const vp = await cdp.evaluate(`({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, nodes: ${APP.count}, edges: document.querySelectorAll('.react-flow__edge').length,
    videos: document.querySelectorAll('video').length, videosLoaded: [...document.querySelectorAll('video')].filter((v) => v.readyState > 0).length,
    imgs: document.images.length, imgsLoaded: [...document.images].filter((i) => i.complete && i.naturalWidth > 0).length,
    netMB: Math.round(performance.getEntriesByType('resource').reduce((a, e) => a + (e.encodedBodySize || 0), 0) / 1048576) })`)
  const heap0 = (await metrics(cdp)).JSHeapUsedSize
  const out = { size, open: { ...open, total: Date.now() - t0 }, dom: vp, heapMB: r1(heap0 / 1048576), load: await cpuLoad(), steps: {} }
  await cdp.evaluate('__perf.start(false)')
  await sleep(1000)
  const idle = await cdp.evaluate('__perf.stop()')
  const idleDt = idle.frames.slice(1).map((t, i) => t - idle.frames[i])
  out.idle = { fps: r1(1000 / median(idleDt)), frames: idle.frames.length }
  const vsync = Math.max(6, median(idleDt))
  if (arg('css')) await cdp.evaluate(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(arg('css'))}; document.head.append(s) })()`)
  for (const name of ONLY) {
    if (name === 'multidrag') { await prepareMulti(cdp); await sleep(400) }
    if (name === 'farpan') await zoomOut(cdp)
    const m0 = await metrics(cdp)
    await cdp.evaluate(`__perf.start(${walk})`)
    const step = async () => {
      try {
        await SCENARIOS[name](cdp)
        return null
      } catch (e) {
        return e.message
      }
    }
    if (flag('profile')) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start') }
    const { result: error, split } = flag('trace') ? await traced(cdp, step) : { result: await step(), split: null }
    const profile = flag('profile') ? topFunctions((await cdp.send('Profiler.stop')).profile) : undefined
    await sleep(100)
    const rec = await cdp.evaluate('__perf.stop()')
    const m1 = await metrics(cdp)
    const dt = rec.frames.slice(1).map((t, i) => t - rec.frames[i])
    const dropped = dt.reduce((a, d) => a + Math.max(0, Math.round(d / vsync) - 1), 0)
    out.steps[name] = {
      error,
      frames: dt.length,
      p50: r1(median(dt)),
      p95: r1(pct(dt, 95)),
      worst: r1(Math.max(0, ...dt)),
      dropped,
      dropPct: r1((100 * dropped) / Math.max(1, dt.length + dropped)),
      commits: rec.commits,
      longTasks: rec.long.length,
      longMs: rec.long.reduce((a, b) => a + b, 0),
      taskMsPerFrame: r1(((m1.TaskDuration - m0.TaskDuration) * 1000) / Math.max(1, dt.length)),
      scriptMs: Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000),
      styleMs: Math.round((m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000),
      layoutMs: Math.round((m1.LayoutDuration - m0.LayoutDuration) * 1000),
      layouts: m1.LayoutCount - m0.LayoutCount,
      split,
      renders: walk ? rec.renders : undefined,
      profile,
    }
    await sleep(600)
  }
  out.heapEndMB = r1((await metrics(cdp)).JSHeapUsedSize / 1048576)
  return out
}

function topFunctions(profile) {
  const self = new Map()
  const dt = profile.timeDeltas
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  profile.samples.forEach((id, i) => {
    const f = byId.get(id).callFrame
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0))
  })
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, us]) => `${k} ${Math.round(us / 1000)}`).join(', ')
}

function summarize(size, runs) {
  const steps = {}
  for (const name of ONLY) {
    const list = runs.map((r) => r.steps[name]).filter((s) => s && !s.error)
    if (!list.length) { steps[name] = { error: runs.map((r) => r.steps[name]?.error).join(' | ') }; continue }
    const med = (k) => median(list.map((s) => s[k]))
    steps[name] = { p50: med('p50'), p95: med('p95'), worst: med('worst'), dropped: med('dropped'), dropPct: med('dropPct'), commits: med('commits'), longTasks: med('longTasks'),
      taskMsPerFrame: med('taskMsPerFrame'), scriptMs: med('scriptMs'), styleMs: med('styleMs'), layoutMs: med('layoutMs'), split: list[list.length - 1].split, renders: list[0].renders, profile: list[0].profile }
  }
  return {
    size,
    openMs: median(runs.map((r) => r.open.settled)),
    firstNodeMs: median(runs.map((r) => r.open.first)),
    heapMB: median(runs.map((r) => r.heapMB)),
    netMB: median(runs.map((r) => r.dom.netMB)),
    dom: runs[0].dom,
    idleFps: median(runs.map((r) => r.idle.fps)),
    load: runs.map((r) => r.load),
    steps,
  }
}

const cdp = await openPage(PORT, `/${APP_NAME}/`)
await cdp.send('Page.enable')
await cdp.send('Runtime.enable')
await cdp.send('Performance.enable', { timeDomain: 'timeTicks' })
await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE })
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
const report = []
for (const size of SIZES) {
  const runs = []
  for (let i = 0; i < RUNS; i++) {
    const r = await run(cdp, size, flag('renders'))
    runs.push(r)
    console.error(`[${size} run ${i + 1}] open ${r.open.settled}ms idle ${r.idle.fps}fps load ${r.load}% ` +
      ONLY.map((n) => `${n}: p50 ${r.steps[n].p50} p95 ${r.steps[n].p95} drop ${r.steps[n].dropped} commits ${r.steps[n].commits}${r.steps[n].error ? ' ERR ' + r.steps[n].error : ''}`).join(' | '))
  }
  report.push(summarize(size, runs))
}
if (!flag('keep')) await cdp.send('Page.navigate', { url: 'about:blank' })
cdp.close()

const rows = []
for (const s of report) {
  rows.push(`\n## ${s.size} nodes  open ${s.openMs} ms (first node ${s.firstNodeMs} ms)  heap ${s.heapMB} MB  dom nodes ${s.dom.nodes} edges ${s.dom.edges} videos ${s.dom.videosLoaded}/${s.dom.videos} imgs ${s.dom.imgsLoaded}/${s.dom.imgs} net ${s.netMB} MB  idle ${s.idleFps} fps  dpr ${s.dom.dpr}  cpu load ${s.load.join('/')}%`)
  rows.push('| step | p50 ms | p95 ms | worst ms | dropped | drop % | commits | long tasks | main ms/frame | script ms | style ms | layout ms | trace split (script/style/layout/paint/other/raster) |')
  rows.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const [name, st] of Object.entries(s.steps)) {
    if (st.error) { rows.push(`| ${name} | error: ${st.error} |`); continue }
    const sp = st.split ? `${st.split.scripting}/${st.split.style}/${st.split.layout}/${st.split.paint}/${st.split.other}/${st.split.raster}` : ''
    rows.push(`| ${name} | ${st.p50} | ${st.p95} | ${st.worst} | ${st.dropped} | ${st.dropPct} | ${st.commits} | ${st.longTasks} | ${st.taskMsPerFrame} | ${st.scriptMs} | ${st.styleMs} | ${st.layoutMs} | ${sp} |`)
    if (st.profile) rows.push(`|  js self | ${st.profile} |`)
    if (st.split?.top) rows.push(`|  self time | ${st.split.top} |`)
    if (st.renders) rows.push(`|  renders | ${st.renders.map(([n, c]) => `${n} ${c}`).join(', ')} |`)
  }
}
console.log(rows.join('\n'))
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(report, null, 2))
