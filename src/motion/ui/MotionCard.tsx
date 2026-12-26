import { useEffect, useState } from 'react'

import { filmAction, filmOutput } from '../../actionkit/film'
import { renderNodes } from '../../actionkit/preview'
import { saveAction } from '../../actions/registry'
import { useActions } from '../../actions/store'
import { useUpstream } from '../../actions/ui/NodeParts'
import { useBot } from '../../agent/bot'
import { CUSTOM_WIDTH } from '../../canvas/layout'
import { currentOutput, useReel, type MotionNode } from '../../canvas/store'
import { canGenerate, inputKey } from '../../generation/generate'
import { run, useCancelling } from '../../generation/jobs'
import { Failure, Running, Stale, stopJob } from '../../nodes/JobStatus'
import { NodeShell } from '../../nodes/NodeShell'
import { Pager } from '../../nodes/Pager'
import { VideoPlayer } from '../../nodes/VideoPlayer'
import { t } from '../../platform/i18n'
import { confirmRegenerate } from '../../script/ui/confirm'
import { IconAction, IconArrowUp, IconStop } from '../../ui/icons'
import { attempt } from '../../ui/Toast'
import { askAgent } from '../ask'
import { frameCount, missingFiles, shownFilm, stillAt } from '../film'
import { useFilmPreview } from '../preview'
import { MotionFiles, MotionForm } from './MotionForm'

function Frames({ node }: { node: MotionNode }) {
  const { job, film } = node.data
  const progress = useReel((s) => (job ? s.progress[job.id] : undefined))
  const total = film && renderNodes(film.workflow, filmOutput(film)).length === 1 ? frameCount(film) : 0
  if (!progress || !total) return null
  return <div className="cr-motion-frames">{t('motion.frame', Math.round(progress * total), total)}</div>
}

function Broken({ onFix }: { onFix: () => void }) {
  return (
    <div className="cr-motion-broken">
      <span>{t('motion.broken')}</span>
      <button className="cr-act-link nodrag" onClick={onFix}>{t('motion.fix')}</button>
    </div>
  )
}

function Ask({ node, ask, error }: { node: MotionNode; ask: (text: string) => Promise<boolean>; error: string }) {
  const [text, setText] = useState('')
  const busy = useBot((s) => !!s.chats.find((c) => c.id === node.data.asking)?.busy)
  const send = () => { if (text.trim() && !busy) void ask(text.trim()).then((ok) => ok && setText('')) }
  const note = error || (busy ? t('motion.asking') : '')
  return (
    <>
      <div className="cr-motion-ask nodrag nowheel">
        <textarea
          className="cr-act-textarea"
          rows={1}
          value={text}
          disabled={busy}
          placeholder={t(node.data.film ? 'motion.askChange' : 'motion.askNew')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
        />
        <button className="cr-act-icon" title={t('motion.ask')} aria-label={t('motion.ask')} disabled={busy || !text.trim()} onClick={send}><IconArrowUp size={14} /></button>
      </div>
      {note && <small className={`cr-notice${error ? ' is-warn' : ''}`}>{note}</small>}
    </>
  )
}

function Picture({ node, frame }: { node: MotionNode; frame: string | null }) {
  const src = currentOutput(node)
  const stale = !node.data.job && node.data.genKey !== inputKey(node)
  const over = frame && (!src || (stale && !node.data.current)) ? frame : null
  return (
    <div className={`cr-act-result cr-motion-picture${node.data.film?.transparent ? ' is-clear' : ''}`} style={{ aspectRatio: node.data.film && node.data.aspect }}>
      {src && <VideoPlayer id={node.id} src={src} selected={!!node.selected} onMeta={() => {}} still={stillAt(node)} />}
      {over && <img className={`cr-act-media${src ? ' cr-motion-over' : ''}`} src={over} alt="" draggable={false} />}
      <Running node={node} />
      <Frames node={node} />
      <Pager node={node} />
      <Failure node={node} covered={!!src || !!over} />
      <Stale node={node} />
    </div>
  )
}

export function MotionCard({ node }: { node: MotionNode }) {
  useUpstream(node.id)
  const cancelling = useCancelling((s) => !!s[node.id])
  const [error, setError] = useState('')
  const film = shownFilm(node)
  const { frame, broken } = useFilmPreview(film)
  const running = !!node.data.job
  const missing = film ? missingFiles(film) : []
  useEffect(() => setError(''), [film?.made])
  const go = () => (running ? attempt(stopJob(node)) : void confirmRegenerate(node).then((ok) => ok && run(node.id)))
  const ask = async (text: string) => {
    setError('')
    try {
      await askAgent(node.id, text)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }
  const keep = async () => {
    await saveAction(filmAction(film!, film!.title))
    useActions.setState({ open: true })
  }
  return (
    <NodeShell node={node} width={CUSTOM_WIDTH}>
      <div className="cr-act-node">
        {(film || currentOutput(node) || running) && <Picture node={node} frame={frame} />}
        {broken && <Broken onFix={() => void ask(t('motion.fixRequest'))} />}
        {film && <MotionForm node={node} />}
        <MotionFiles node={node} />
        {missing.length > 0 && <small className="cr-notice is-warn">{t('actions.missing', missing.join(', '))}</small>}
        <Ask node={node} ask={ask} error={error} />
        {film && (
          <div className="cr-act-bar">
            <span className="cr-act-desc" />
            <button className="cr-act-icon nodrag" title={t('motion.saveAction')} aria-label={t('motion.saveAction')} onClick={() => attempt(keep())}><IconAction size={14} /></button>
            <button className={`cr-act-run nodrag${running ? ' is-running' : ''}`} disabled={!running && (!canGenerate(node) || cancelling)} onClick={go}>
              {running ? <IconStop /> : <IconArrowUp size={14} />}{t(running ? 'gen.stop' : 'motion.render')}
            </button>
          </div>
        )}
      </div>
    </NodeShell>
  )
}
