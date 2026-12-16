import { useReactFlow } from '@xyflow/react'
import { useState } from 'react'

import { useUi } from '../../canvas/ui/uiState'
import { t } from '../../platform/i18n'
import { useEscape } from '../../ui/escape'
import { IconClose } from '../../ui/icons'
import { AssetGrid } from './AssetGrid'
import { HistoryPane } from './HistoryDialog'
import { insertSubject } from './LibraryPanels'
import { IconNav } from './libraryIcons'
import { SubjectLibrary } from './SubjectLibrary'
import '../../styles/library.css'
import '../../styles/media-assets.css'

const SECTIONS = ['history', 'saved'] as const

function SavedPane({ close }: { close: () => void }) {
  const rf = useReactFlow()
  const [tab, setTab] = useState<'assets' | 'subjects'>('assets')
  return (
    <div className="cr-libdlg-pane">
      <header className="cr-hist-head cr-libdlg-tabs">
        {(['assets', 'subjects'] as const).map((k) => (
          <button key={k} className={k === tab ? 'is-active' : ''} onClick={() => setTab(k)}>{t(k === 'assets' ? 'massets.personal' : 'massets.subjects')}</button>
        ))}
        <span className="cr-gen-fill" />
        <button className="cr-chars-icon" title={t('massets.close')} onClick={close}><IconClose size={16} /></button>
      </header>
      {tab === 'assets'
        ? <AssetGrid close={close} />
        : <SubjectLibrary onAdd={(s) => { insertSubject(s, rf.screenToFlowPosition({ x: innerWidth / 2, y: innerHeight / 2 })); close() }} />}
    </div>
  )
}

export function LibraryDialog() {
  const section = useUi((s) => s.library)
  const close = () => useUi.setState({ panel: null, historyFrom: null, library: 'history' })
  useEscape(close)
  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-hist cr-libdlg" onClick={(e) => e.stopPropagation()}>
        <aside className="cr-libdlg-nav">
          <b>{t('massets.libraryTitle')}</b>
          {SECTIONS.map((id) => {
            const Icon = IconNav[id]
            return (
              <button key={id} aria-pressed={section === id} className={section === id ? 'is-active' : ''} onClick={() => useUi.setState({ library: id })}>
                <span><Icon /></span>{t(`massets.${id}`)}
              </button>
            )
          })}
        </aside>
        {section === 'history' ? <HistoryPane close={close} /> : <SavedPane close={close} />}
      </div>
    </div>
  )
}
