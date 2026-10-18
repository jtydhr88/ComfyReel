import { useRef, useState } from 'react'

import { saveBlob } from '../platform/download'
import { t } from '../platform/i18n'
import { snap } from '../platform/snap'
import { IconSpark } from '../ui/icons'
import { Popover } from '../ui/Popover'
import { persist } from './agent'
import { exportGlb } from './glb'
import { sendToCanvas } from './handoff'
import { IconDownload, IconExport } from './icons'
import { shotAt } from './spec'
import type { StudioStage } from './stage'
import { useStudio } from './state'
import { canRecord, recordStudio } from './video'

type Tab = 'video' | 'image' | 'glb'
type Phase = 'saving' | 'rendering' | 'uploading' | null

const LONG = 1920

function frameSize(stage: StudioStage): [number, number] {
  const host = stage.renderer.domElement
  const f = stage.frameRect(host.clientWidth, host.clientHeight)
  const k = Math.min(devicePixelRatio, LONG / Math.max(f.w, f.h))
  return [snap(f.w * k, 2), snap(f.h * k, 2)]
}

const renderPng = (stage: StudioStage) => {
  const [w, h] = frameSize(stage)
  return stage.renderImage(stage.currentCamera() ?? shotAt(stage.spec!, stage.time), w, h, 'image/png')
}

const title = () => useStudio.getState().meta?.name ?? 'studio'

export async function downloadPng(stage: StudioStage) {
  saveBlob(await renderPng(stage), `${title()}.png`)
}

export function ExportMenu({ stage }: { stage: StudioStage | null }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('video')
  const [phase, setPhase] = useState<Phase>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState('')
  const name = useStudio((s) => s.meta?.name ?? '')
  const ratio = useStudio((s) => s.settings.aspect)
  const duration = useStudio((s) => s.spec?.duration ?? 0)
  const ready = useStudio((s) => s.ready) && !!stage
  const videoBlocked = !canRecord() ? t('studio3d.videoPending') : duration <= 0 ? t('studio3d.noAnimation') : ''
  const size = stage && ready ? frameSize(stage) : null
  const produce = async (): Promise<Blob> => {
    setPhase('rendering')
    if (tab === 'glb') return exportGlb(stage!)
    if (tab === 'image') return renderPng(stage!)
    return recordStudio(stage!, ...frameSize(stage!))
  }
  const run = async (fn: () => Promise<void>) => {
    setError('')
    try {
      await fn()
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPhase(null)
    }
  }
  const download = () => run(async () => saveBlob(await produce(), `${title()}.${tab === 'glb' ? 'glb' : tab === 'image' ? 'png' : 'mp4'}`))
  const toCanvas = () => run(async () => {
    setPhase('saving')
    await persist(stage)
    const blob = await produce()
    setPhase('uploading')
    setDone(await sendToCanvas(blob, tab === 'image' ? 'image' : 'video', title(), ratio))
  })
  return (
    <>
      <button ref={ref} className="cr-s3-export" disabled={!ready} onClick={() => setOpen(!open)}><IconExport />{phase ? t(`studio3d.phase.${phase}`) : t('studio3d.export')}</button>
      <Popover anchor={ref.current} open={open} onClose={() => !phase && setOpen(false)} placement="bottom" className="cr-s3-export-pop">
        <b className="cr-s3-export-title">{name}</b>
        <div className="cr-s3-tabs">
          {(['video', 'image', 'glb'] as Tab[]).map((k) => <button key={k} className={k === tab ? 'is-active' : ''} onClick={() => setTab(k)}>{t(`studio3d.tab.${k}`)}</button>)}
        </div>
        {tab !== 'glb' && <div className="cr-s3-row"><span>{t('studio3d.quality')}</span><span>{t('studio3d.qualityHigh')}</span></div>}
        <div className="cr-s3-row"><span>{t('studio3d.format')}</span><span>{tab === 'video' ? 'MP4' : tab === 'image' ? 'PNG' : 'GLB'}</span></div>
        {tab !== 'glb' && size && <div className="cr-s3-row"><span>{t('studio3d.resolution')}</span><span>{size[0]} × {size[1]}</span></div>}
        {tab === 'video' && videoBlocked && <p className="cr-s3-hint">{videoBlocked}</p>}
        {error && <p className="cr-s3-hint is-error">{error}</p>}
        <div className="cr-s3-export-actions">
          <button className="cr-s3-download" disabled={!!phase || (tab === 'video' && !!videoBlocked)} onClick={() => void download()}><IconDownload />{t('studio3d.download')}</button>
          {tab !== 'glb' && <button className="cr-s3-tocanvas" disabled={!!phase || (tab === 'video' && !!videoBlocked)} onClick={() => void toCanvas()}><IconSpark />{t('studio3d.toCanvas')}</button>}
        </div>
      </Popover>
      {done && (
        <div className="cr-s3-toast">
          <span>{t('studio3d.canvasDone')}</span>
          <button onClick={() => { window.open(`${location.pathname}?project=${done}`, '_blank'); setDone(null) }}>{t('studio3d.openCanvas')}</button>
          <button onClick={() => setDone(null)}>×</button>
        </div>
      )}
    </>
  )
}
