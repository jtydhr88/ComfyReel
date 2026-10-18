import { ReactFlowProvider } from '@xyflow/react'
import { lazy, Suspense, useEffect, useState } from 'react'

import { t } from './platform/i18n'
import { startJobs } from './generation/jobs'
import { LONG_JOBS } from './generation/longVideo'
import { loadMaterials } from './generation/materials'
import { loadModels } from './generation/models'
import { loadProject, nextCanvasName } from './canvas/projects'
import { useReel, type Project } from './canvas/store'
import { flush, startSync } from './canvas/sync'
import { Canvas } from './canvas/ui/Canvas'
import { Home } from './home/Home'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { toast } from './ui/Toast'
import './styles/common.css'

const StudioEditor = lazy(() => import('./studio3d/Editor').then((m) => ({ default: m.StudioEditor })))
const PhonePage = lazy(() => import('./director3d/vcam/PhonePage').then((m) => ({ default: m.PhonePage })))

const saved = (ok: boolean) => (ok ? toast(t('sync.saved')) : toast(t('sync.saveFailed'), true, { label: t('sync.retryNow'), run: () => void flush() }))

function Editor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ project: Project | null } | null>(null)
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setFailed('')
    Promise.all([loadModels(), loadMaterials()]).then(() => Promise.all([loadProject(id), nextCanvasName()])).then(([project, name]) => {
      useReel.getState().load(id, project ?? { name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } })
      setLoaded({ project })
    }, (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)))
  }, [id, attempt])
  useEffect(() => {
    if (!loaded) return
    const stopSync = startSync(id, loaded.project, saved)
    const stopJobs = startJobs([LONG_JOBS])
    return () => { stopJobs(); stopSync() }
  }, [id, loaded])
  if (failed) return (
    <div className="cr-loading cr-load-failed" role="alert">
      <p>{t('load.failed')}</p>
      <small>{failed}</small>
      <button onClick={() => setAttempt((n) => n + 1)}>{t('load.retry')}</button>
    </div>
  )
  if (!loaded) return <div className="cr-loading" />
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  )
}

function Page() {
  const params = new URLSearchParams(location.search)
  const id = params.get('project')
  const studio = params.get('studio')
  if (params.has('vcam')) return <Suspense fallback={<div className="cr-loading" />}><PhonePage /></Suspense>
  if (studio) return <Suspense fallback={<div className="cr-loading" />}><StudioEditor id={studio} /></Suspense>
  return id ? <Editor id={id} /> : <Home />
}

export const App = () => <ErrorBoundary><Page /></ErrorBoundary>
