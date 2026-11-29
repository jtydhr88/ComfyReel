const CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing']

const GROUP = {
  scripting: ['FunctionCall', 'EvaluateScript', 'EventDispatch', 'TimerFire', 'FireAnimationFrame', 'RunMicrotasks', 'V8.Execute', 'v8.compile', 'v8.callFunction',
    'MajorGC', 'MinorGC', 'V8.GC_SCAVENGER', 'V8.GC_MARK_COMPACTOR', 'BlinkGC.AtomicPhase', 'XHRReadyStateChange', 'XHRLoad', 'ParseHTML'],
  style: ['UpdateLayoutTree', 'RecalculateStyles', 'ParseAuthorStyleSheet', 'InvalidateLayout', 'ScheduleStyleRecalculation'],
  layout: ['Layout', 'IntersectionObserverController::computeIntersections', 'ComputeIntersections'],
  paint: ['PrePaint', 'Paint', 'PaintImage', 'Layerize', 'UpdateLayer', 'UpdateLayerTree', 'CompositeLayers', 'Commit', 'PaintSetup', 'Decode Image', 'Draw LazyPixelRef'],
}
const GROUP_OF = new Map(Object.entries(GROUP).flatMap(([g, names]) => names.map((n) => [n, g])))
const RASTER = new Set(['RasterTask', 'ImageDecodeTask', 'Decode Image', 'GPUTask', 'Rasterize'])

export async function traced(cdp, fn) {
  const events = []
  const off = cdp.on('Tracing.dataCollected', (p) => events.push(...p.value))
  const done = new Promise((r) => { const o = cdp.on('Tracing.tracingComplete', () => { o(); r() }) })
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: CATS, recordMode: 'recordAsMuchAsPossible' }, transferMode: 'ReportEvents' })
  const result = await fn()
  await cdp.send('Tracing.end')
  await done
  off()
  return { result, split: split(events) }
}

function split(events) {
  const names = events.filter((e) => e.ph === 'M' && e.name === 'thread_name')
  const mains = names.filter((e) => e.args.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`)
  const busy = new Map()
  for (const e of events) if (e.ph === 'X' && mains.includes(`${e.pid}:${e.tid}`)) busy.set(`${e.pid}:${e.tid}`, (busy.get(`${e.pid}:${e.tid}`) ?? 0) + 1)
  const main = [...busy].sort((a, b) => b[1] - a[1])[0]?.[0]
  const [pid] = (main ?? '0:0').split(':').map(Number)
  const out = { scripting: 0, style: 0, layout: 0, paint: 0, other: 0, raster: 0, gpu: 0 }
  const byName = new Map()
  const list = events.filter((e) => e.ph === 'X' && `${e.pid}:${e.tid}` === main && e.dur).sort((a, b) => a.ts - b.ts || b.dur - a.dur)
  const stack = []
  const close = (until) => {
    while (stack.length && stack[stack.length - 1].end <= until) {
      const top = stack.pop()
      const g = top.group ?? 'other'
      out[g] += top.self
      byName.set(top.name, (byName.get(top.name) ?? 0) + top.self)
    }
  }
  for (const e of list) {
    close(e.ts)
    const parent = stack[stack.length - 1]
    if (parent) parent.self -= e.dur
    const own = GROUP_OF.get(e.name)
    const level = stack.length === 0 && e.name === 'RunTask'
    stack.push({ name: e.name, end: e.ts + e.dur, self: e.dur, group: own ?? (level ? 'other' : parent?.group) })
  }
  close(Infinity)
  for (const e of events) {
    if (e.ph !== 'X' || !e.dur) continue
    if (e.pid === pid && RASTER.has(e.name) && `${e.pid}:${e.tid}` !== main) out.raster += e.dur
    if (e.pid !== pid && (e.name === 'GPUTask' || e.name === 'CommandBufferStub::OnAsyncFlush')) out.gpu += e.dur
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] / 1000)
  out.top = [...byName].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, us]) => `${n} ${Math.round(us / 1000)}`).join(', ')
  return out
}
