import { useEffect, useState } from 'react'

import { t } from '../../platform/i18n'
import { completeViews } from '../subjectViews'
import { IconCheck, IconRefresh } from '../../ui/icons'
import '../../styles/library.css'

export function SmartViews({ main, room, start, onPick, onClose }: { main: string; room: number; start: Promise<string[]>; onPick: (views: string[]) => void; onClose: () => void }) {
  const [job, setJob] = useState(start)
  const [views, setViews] = useState<string[]>([])
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    setChosen([])
    job.then((v) => { if (live) setViews(v) }, (e: Error) => { if (live) setError(e.message) }).finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [job])
  const toggle = (v: string) => setChosen(chosen.includes(v) ? chosen.filter((x) => x !== v) : chosen.length < room ? [...chosen, v] : chosen)
  return (
    <div className="cr-subj-views">
      <header><b>{t('subj.smartTitle')}</b><small>{t('subj.smartHint', Math.min(3, room))}</small></header>
      <div className="cr-subj-views-grid">
        <figure><img src={main} /><figcaption>{t('subj.mainRef')}</figcaption></figure>
        {busy && [0, 1, 2].map((i) => <figure key={i} className="is-busy"><span>{t('subj.completing')}</span></figure>)}
        {!busy && views.map((v, i) => (
          <figure key={v} className={chosen.includes(v) ? 'is-on' : ''} onClick={() => toggle(v)}>
            <img src={v} />
            <i className="cr-lib-check">{chosen.includes(v) && <IconCheck size={12} />}</i>
            <figcaption>{t('subj.view', i + 1)}</figcaption>
          </figure>
        ))}
      </div>
      {error && <div className="cr-subj-error">{t('subj.smartFailed')} {error}</div>}
      <footer>
        <button disabled={busy} onClick={() => setJob(completeViews(main))}><IconRefresh size={14} />{t('subj.regenerate')}</button>
        <span className="cr-gen-fill" />
        <button onClick={onClose}>{t('ask.cancel')}</button>
        <button className="is-primary" disabled={!chosen.length} onClick={() => onPick(chosen)}>{t('subj.useViews')}</button>
      </footer>
    </div>
  )
}
