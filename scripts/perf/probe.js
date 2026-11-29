// Injected before the page scripts: counts React commits (and, on request, which components rendered),
// records rAF frame times and long tasks. Read through window.__perf.
;(() => {
  const perf = { commits: 0, walk: false, renders: new Map(), frames: [], recording: false, long: [] }
  window.__perf = perf
  const seen = new WeakMap()
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  const nameOf = (f) => {
    const t = f.type
    if (!t) return '?'
    return t.displayName || t.name || t.type?.displayName || t.type?.name || t.render?.displayName || t.render?.name || '?'
  }
  const walk = (root) => {
    const stack = [root.current]
    while (stack.length) {
      const f = stack.pop()
      if (COMPONENT.has(f.tag)) {
        const prev = seen.get(f) ?? (f.alternate && seen.get(f.alternate))
        if (!prev || prev[0] !== f.memoizedProps || prev[1] !== f.memoizedState) {
          const name = nameOf(f)
          perf.renders.set(name, (perf.renders.get(name) ?? 0) + 1)
        }
        const rec = [f.memoizedProps, f.memoizedState]
        seen.set(f, rec)
        if (f.alternate) seen.set(f.alternate, rec)
      }
      if (f.sibling) stack.push(f.sibling)
      if (f.child) stack.push(f.child)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(renderer) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); return id },
    onCommitFiberRoot(_id, root) {
      perf.root = root
      if (!perf.recording) return
      perf.commits++
      if (perf.walk) walk(root)
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
  perf.start = (walkRenders) => {
    perf.commits = 0
    perf.renders = new Map()
    perf.walk = !!walkRenders
    if (perf.walk && perf.root) { walk(perf.root); perf.renders = new Map() }
    perf.frames = []
    perf.long = []
    perf.recording = true
    const gen = (perf.gen = (perf.gen ?? 0) + 1)
    const tick = (t) => {
      if (!perf.recording || gen !== perf.gen) return
      perf.frames.push(t)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  perf.stop = () => {
    perf.recording = false
    return { commits: perf.commits, frames: perf.frames, long: perf.long, renders: [...perf.renders].sort((a, b) => b[1] - a[1]).slice(0, 25) }
  }
  try {
    new PerformanceObserver((list) => {
      if (perf.recording) for (const e of list.getEntries()) perf.long.push(Math.round(e.duration))
    }).observe({ type: 'longtask', buffered: false })
  } catch {}
})()
