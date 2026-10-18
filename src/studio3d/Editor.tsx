import { useEffect, useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { GpuGate, GpuNotice } from '../three/GpuGate'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import { ratioOf } from '../generation/models'
import { persist, runPrompt } from './agent'
import { AssetsPanel } from './AssetsPanel'
import { cameraPose } from './build'
import { Composer } from './Composer'
import { Header } from './Header'
import { Monitors } from './Monitors'
import { addKey, patchKey } from './pathEdit'
import { loadStudio } from './projects'
import { ShotTimeline } from './ShotTimeline'
import { emptySpec } from './spec'
import { StudioStage, type Tool } from './stage'
import { moveElement, removeElement, useStudio } from './state'
import '../styles/studio3d.css'

const AUTOSAVE_MS = 2000

function useSync(stage: StudioStage | null) {
  const spec = useStudio((s) => s.spec)
  const selected = useStudio((s) => s.selected)
  const waypoint = useStudio((s) => s.waypoint)
  const mode = useStudio((s) => s.mode)
  const view = useStudio((s) => s.view)
  const playing = useStudio((s) => s.playing)
  const aspect = useStudio((s) => s.settings.aspect)
  const save = useStudio((s) => s.save)
  useEffect(() => {
    if (stage && spec && stage.spec !== spec) void stage.load(spec).then((built) => built && useStudio.getState().set({ ready: true }))
  }, [stage, spec])
  useEffect(() => {
    if (!stage) return
    stage.mode = mode
    stage.view = view
    stage.aspect = ratioOf(aspect)
    stage.select(selected, waypoint)
  }, [stage, selected, waypoint, mode, view, aspect])
  useEffect(() => { stage?.play(playing) }, [stage, playing])
  useEffect(() => {
    if (save !== 'dirty') return
    const timer = setTimeout(() => void persist(stage), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [save, stage])
}

function useKeys(stage: StudioStage | null, setTool: (t: Tool) => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return
      const s = useStudio.getState()
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') e.shiftKey ? s.redo() : s.undo()
      else if (mod && e.key.toLowerCase() === 's') void persist(stage)
      else if (mod) return
      else if (e.key === ' ') s.set({ playing: !s.playing })
      else if (e.key === 'w' || e.key === 'W') setTool('translate')
      else if (e.key === 'e' || e.key === 'E') setTool('rotate')
      else if (e.key === 'Escape') s.set({ selected: null })
      else if ((e.key === 'Delete' || e.key === 'Backspace') && s.selected && s.spec) s.edit(removeElement(s.spec, s.selected))
      else if ((e.key === 'h' || e.key === 'H') && s.selected && s.spec) s.edit({ ...s.spec, objects: s.spec.objects.map((o) => (o.id === s.selected ? { ...o, hidden: !o.hidden } : o)) })
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') stage?.seek(
        Math.max(0, Math.min(s.spec?.duration ?? 0, (stage?.time ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1))),
      )
      else if ((e.key === 'i' || e.key === 'I') && stage?.built && s.spec?.cameras.some((c) => c.id === s.selected)) {
        const c = s.spec.cameras.find((x) => x.id === s.selected)!
        s.edit(addKey(s.spec, c.id, stage.time, cameraPose(stage.built, s.spec, c, stage.time).position))
      } else if (e.key === 'Home') stage?.seek(0)
      else if (e.key === 'End') stage?.seek(s.spec?.duration ?? 0)
      else return
      e.preventDefault()
      if (stage) s.set({ time: stage.time })
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [stage, setTool])
}

function Workspace() {
  const host = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<StudioStage | null>(null)
  const [failure, setFailure] = useState<Error | null>(null)
  const [panels, setPanels] = useState({ monitors: true, assets: true, timeline: true })
  const [tool, setToolState] = useState<Tool>('translate')
  if (failure) throw failure
  useEffect(() => {
    let created: StudioStage
    try {
      created = new StudioStage(host.current!, {
        select: (id) => useStudio.getState().set({ selected: id, waypoint: null }),
        waypoint: (waypoint) => useStudio.getState().set({ waypoint }),
        movedKey: (waypoint, position) => {
          const { spec, edit } = useStudio.getState()
          if (spec) edit(patchKey(spec, waypoint.camera, waypoint.index, { position }))
        },
        time: (time) => useStudio.getState().set({ time, playing: created.playing }),
        moved: (id, delta, yaw) => {
          const { spec, edit } = useStudio.getState()
          if (spec) edit(moveElement(spec, id, delta, yaw))
        },
      })
    } catch (e) {
      setFailure(e instanceof Error ? e : new Error(String(e)))
      return
    }
    setStage(created)
    return () => {
      void persist(created)
      created.dispose()
    }
  }, [])
  useEffect(() => {
    const { pending, set } = useStudio.getState()
    if (!stage || !pending) return
    set({ pending: null })
    void runPrompt(stage, pending)
  }, [stage])
  const setTool = (next: Tool) => { setToolState(next); stage?.setTool(next) }
  useSync(stage)
  useKeys(stage, setTool)
  const toggle = (k: keyof typeof panels) => setPanels({ ...panels, [k]: !panels[k] })
  return (
    <div className={`cr-s3-editor${panels.assets ? ' has-assets' : ''}`}>
      <div className="cr-s3-stage">
        <div className="cr-s3-host" ref={host} data-animation-preview />
        <Header stage={stage} panels={panels} toggle={toggle} tool={tool} setTool={setTool} />
        {panels.monitors && <Monitors stage={stage} />}
        <Composer stage={stage} />
      </div>
      {panels.assets && <AssetsPanel stage={stage} />}
      {panels.timeline && <ShotTimeline stage={stage} />}
    </div>
  )
}

export function StudioEditor({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading')
  useEffect(() => {
    void loadStudio(id).then((studio) => {
      if (!studio) return setState('missing')
      const { meta, config } = studio
      const pending = config.pending ?? null
      useStudio.getState().set({
        meta,
        settings: config.settings,
        spec: config.spec ?? (pending ? null : emptySpec(meta.name)),
        messages: config.messages,
        pending,
        past: [],
        future: [],
        save: pending ? 'dirty' : 'saved',
      })
      document.title = meta.name
      setState('ready')
    })
  }, [id])
  if (state === 'loading') return <div className="cr-loading" />
  if (state === 'missing') return <div className="cr-s3-missing">{t('studio3d.missing')}</div>
  return (
    <>
      <ErrorBoundary><GpuGate feature="studio"><Workspace /></GpuGate></ErrorBoundary>
      <GpuNotice />
    </>
  )
}
