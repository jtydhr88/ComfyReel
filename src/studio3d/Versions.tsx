import { useState } from 'react'

import { t } from '../platform/i18n'
import { useStudio } from './state'
import { listVersions, saveVersion, type Version } from './versionStore'
import '../styles/studio3d.css'

export function Versions() {
  const [list, setList] = useState<Version[] | null>(null)
  const [note, setNote] = useState('')
  const ready = useStudio((s) => !!s.spec && !!s.meta && !s.generating)
  const refresh = async () => {
    const { meta } = useStudio.getState()
    try {
      setList(await listVersions(meta!.id))
    } catch {
      setNote(t('studio3d.versions.unavailable'))
    }
  }
  const save = async () => {
    const { meta, settings, spec } = useStudio.getState()
    try {
      await saveVersion(meta!.id, meta!.name, settings, spec!)
      setNote(t('studio3d.versions.saved'))
      if (list) await refresh()
    } catch {
      setNote(t('studio3d.versions.saveFailed'))
    }
  }
  const restore = (v: Version) => {
    const { edit, set } = useStudio.getState()
    set({ settings: v.settings, selected: null, playing: false })
    edit(v.spec)
    setNote(t('studio3d.versions.restored'))
  }
  return (
    <>
      <button disabled={!ready} onClick={() => void save()}>{t('studio3d.versions.save')}</button>
      <button className={list ? 'is-active' : ''} disabled={!ready} onClick={() => (list ? setList(null) : void refresh())}>{t('studio3d.versions.history')}</button>
      {list && (
        <div className="cr-s3-versions">
          {list.length ? list.map((v) => (
            <button key={v.capturedAt} onClick={() => restore(v)} title={t('studio3d.versions.restore')}>
              <span>{v.title}</span><small>{new Date(v.capturedAt).toLocaleString()}</small>
            </button>
          )) : <div className="cr-s3-versions-empty">{t('studio3d.versions.empty')}</div>}
          <div className="cr-s3-versions-hint">{t('studio3d.versions.hint')}</div>
        </div>
      )}
      {note && <div className="cr-s3-menu-state">{note}</div>}
    </>
  )
}
