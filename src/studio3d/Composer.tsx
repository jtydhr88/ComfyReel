import { useEffect, useState } from 'react'

import { uploadFile } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { IconClose, IconPlus, IconSpark, IconText } from '../ui/icons'
import { runPrompt } from './agent'
import { Annotate } from './Annotate'
import { IconAnnotate } from './icons'
import { SettingsChips } from './SettingsChips'
import type { StudioStage } from './stage'
import { elementName, useStudio } from './state'

const MAX_REFS = 4

function pickImages(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = true
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve([])
    input.click()
  })
}

export function Composer({ stage }: { stage: StudioStage | null }) {
  const [text, setText] = useState('')
  const [history, setHistory] = useState(false)
  const [refs, setRefs] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [annotating, setAnnotating] = useState(false)
  const spec = useStudio((s) => s.spec)
  const selected = useStudio((s) => s.selected)
  const messages = useStudio((s) => s.messages)
  const settings = useStudio((s) => s.settings)
  const generating = useStudio((s) => s.generating)
  const ready = useStudio((s) => s.ready)
  const set = useStudio((s) => s.set)
  const tag = spec && selected ? `@${elementName(spec, selected)}(id:${selected})` : ''
  const send = () => {
    const body = text.trim()
    if (!body || !stage || generating || uploading) return
    setText('')
    setRefs([])
    setHistory(true)
    void runPrompt(stage, tag ? `${tag} ${body}` : body, refs)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.key.toLowerCase() !== 'p' || !stage?.built || (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]'))) return
      e.preventDefault()
      setAnnotating(true)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [stage])
  const attach = async () => {
    const files = (await pickImages()).slice(0, MAX_REFS - refs.length)
    if (!files.length) return
    setUploading(true)
    try {
      const urls = await Promise.all(files.map((f) => uploadFile(f, f.name)))
      setRefs((r) => [...r, ...urls].slice(0, MAX_REFS))
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className="cr-s3-composer-dock">
      {history && messages.length > 0 && (
        <div className="cr-s3-history">
          {messages.map((m, i) => (
            <div key={i} className={`cr-s3-msg is-${m.role}`}>
              {m.images?.length ? <div className="cr-s3-msg-refs">{m.images.map((u) => <img key={u} src={u} />)}</div> : null}
              {m.text}
            </div>
          ))}
        </div>
      )}
      {annotating && stage && <Annotate stage={stage} onExit={() => setAnnotating(false)} onDone={(url) => { setRefs((r) => [...r, url].slice(0, MAX_REFS)); setAnnotating(false) }} />}
      <div className="cr-s3-composer is-dock">
        {(refs.length > 0 || uploading) && (
          <div className="cr-s3-refs">
            {refs.map((u) => (
              <span key={u} className="cr-s3-ref">
                <img src={u} /><button title={t('studio3d.removeRef')} onClick={() => setRefs((r) => r.filter((x) => x !== u))}><IconClose size={10} /></button>
              </span>
            ))}
            {uploading && <span className="cr-s3-ref is-loading"><span className="cr-s3-spin" /></span>}
          </div>
        )}
        {tag && <span className="cr-s3-tag">@{elementName(spec!, selected!)}<button onClick={() => set({ selected: null })}><IconClose size={12} /></button></span>}
        <textarea value={text} disabled={generating} placeholder={generating ? t('studio3d.generating') : t('studio3d.adjustPlaceholder')} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
        <div className="cr-s3-composer-row">
          <button className="cr-s3-chip" title={t('studio3d.addRef')} disabled={generating || uploading || refs.length >= MAX_REFS} onClick={() => void attach()}><IconPlus size={16} /></button>
          <button
            className="cr-s3-chip"
            title={`${t('studio3d.path.title')} ⇧P`}
            aria-label={t('studio3d.annot.title')}
            disabled={generating || !ready || refs.length >= MAX_REFS}
            onClick={() => setAnnotating(true)}
          ><IconAnnotate size={16} /></button>
          {messages.length > 0 && <button className={`cr-s3-chip${history ? ' is-on' : ''}`} title={t('studio3d.history')} onClick={() => setHistory(!history)}><IconText size={16} /></button>}
          {!messages.length && <SettingsChips value={settings} onChange={(v) => set({ settings: v, save: 'dirty' })} />}
          <button className="cr-s3-send" title={t('studio3d.send')} disabled={!text.trim() || generating || uploading || !stage} onClick={send}>
            {generating ? <span className="cr-s3-spin" /> : <IconSpark />}
          </button>
        </div>
      </div>
    </div>
  )
}
