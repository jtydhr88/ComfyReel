import { useEffect, useRef, useState } from 'react'

import { gatherInputs, inputKey, type Inputs } from '../generation/generate'
import { t } from '../platform/i18n'
import { cancel, queuedThisSession, run, useExecuting, usePhase, usePrepared } from '../generation/jobs'
import { modelOf } from '../generation/models'
import { nodeById, upstream, useReel, type ReelNode } from '../canvas/store'
import { ask } from '../ui/ask'
import { IconCheck, IconChevron, IconClose, IconCopy, IconRefresh, stroke } from '../ui/icons'
import { Popover } from '../ui/Popover'
import '../styles/canvas.css'

const IconWarn = ({ size = 16 }: { size?: number }) => stroke(size, <path d="M8.6 3.4L2 15a1.6 1.6 0 001.4 2.4h13.2A1.6 1.6 0 0018 15L11.4 3.4a1.6 1.6 0 00-2.8 0zM10 8v3.5M10 14.2v.1" />)

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return <>{Math.max(0, Math.round((now - since) / 1000))}s</>
}

export async function stopJob(node: ReelNode) {
  const job = node.data.job
  if (!job) return
  const progress = useReel.getState().progress[job.id]
  const title = progress ? t('job.cancelAt', `${Math.round(progress * 100)}%`) : node.type === 'video' ? t('job.cancelVideo') : ''
  if (!title || await ask({ title, message: t('job.cancelMessage'), confirm: t('job.cancelStop'), danger: true })) await cancel(node.id)
}

export function Running({ node }: { node: ReelNode }) {
  const job = node.data.job!
  const progress = useReel((s) => s.progress[job.id])
  const phase = usePhase((s) => s[job.id])
  const prepared = usePrepared((s) => s[job.id])
  const executing = useExecuting((s) => !!s[job.id])
  const queued = phase && 'ahead' in phase
  const eta = (modelOf(node.data.model)?.eta ?? 0) * (queued ? phase.ahead : 0)
  const label = queued ? (eta ? t('job.queuedEta', phase.ahead, eta >= 60 ? `${Math.round(eta / 60)} min` : `${eta}s`) : t('job.queued', phase.ahead))
    : progress !== undefined ? `${t('node.generating')} ${Math.round(progress * 100)}%`
    : executing || !queuedThisSession(job.id) ? t('node.generating')
    : prepared !== undefined ? `${t('job.preparing')} ${Math.round(prepared * 100)}%` : t('job.preparing')
  return (
    <div className="cr-running">
      <div className="cr-spinner" />
      <div className="cr-running-text">{label}{!queued && <> · <Elapsed since={phase && 'since' in phase ? phase.since : job.started} /></>}</div>
      <button className="cr-running-stop nodrag" onClick={() => void stopJob(node)}><IconClose size={12} />{t('job.cancel')}</button>
    </div>
  )
}

function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="cr-fail-id">
      <span title={id}>TaskID: {id}</span>
      <button className="nodrag" title={t(copied ? 'job.copied' : 'job.copyId')} onClick={() => void navigator.clipboard.writeText(id).then(() => setCopied(true))}>
        {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
      </button>
    </span>
  )
}

function upstreamChanged(node: ReelNode): boolean {
  const [old] = JSON.parse(node.data.genKey!) as [Partial<Inputs>]
  const now = gatherInputs(node)
  const texts = upstream(node.id).filter((n) => n.type === 'text').map((n) => n.data.text.trim()).filter(Boolean).join('\n')
  return JSON.stringify([old.images, old.videos, old.audios, old.control]) !== JSON.stringify([now.images, now.videos, now.audios, now.control]) || !String(old.prompt ?? '').startsWith(texts)
}

export function Stale({ node }: { node: ReelNode }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const stale = useReel((s) => {
    const live = s.nodes.find((n) => n.id === node.id)
    return !!live?.data.genKey && !live.data.job && live.data.outputs.length > 0 && inputKey(live) !== live.data.genKey
  })
  if (!stale) return null
  const close = () => setOpen(false)
  return (
    <>
      <button ref={ref} className={`cr-stale nodrag${open ? ' is-open' : ''}`} onClick={() => setOpen(!open)}>
        <IconWarn size={14} />{t('job.stale')}<IconChevron size={10} />
      </button>
      <Popover anchor={ref.current} open={open} onClose={close} placement="bottom" className="cr-zoom-menu cr-stale-menu">
        <div className="cr-stale-hint">{t(upstreamChanged(node) ? 'job.staleHint' : 'job.staleOwn')}</div>
        <button onClick={() => { close(); void run(node.id) }}><IconRefresh size={14} />{t('job.staleRegenerate')}</button>
        <button onClick={() => { close(); useReel.getState().patch(node.id, { genKey: inputKey(nodeById(node.id)!) }) }}><IconClose size={14} />{t('job.staleDismiss')}</button>
      </Popover>
    </>
  )
}

export function Failure({ node, covered }: { node: ReelNode; covered: boolean }) {
  const { error, failedJob, job } = node.data
  if (!error || job) return null
  if (covered) return <div className="cr-node-error" title={error}>{error}</div>
  return (
    <div className="cr-fail">
      <IconWarn size={36} />
      <b>{t('job.failed')}</b>
      <p title={error}>{error}</p>
      {failedJob && <CopyId id={failedJob} />}
      <button className="cr-fail-retry nodrag" onClick={() => void run(node.id)}>{t('job.regenerate')}</button>
    </div>
  )
}
