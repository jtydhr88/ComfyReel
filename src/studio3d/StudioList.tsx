import { useEffect, useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { IconCube, IconMore, IconSpark } from '../ui/icons'
import { Popover } from '../ui/Popover'
import { day } from '../home/ProjectCard'
import { createStudio, deleteStudio, duplicateStudio, listStudios, NAME_MAX, renameStudio, studioHref, type StudioMeta, type StudioSettings } from './projects'
import { SettingsChips } from './SettingsChips'
import '../styles/studio3d.css'

const SUGGESTIONS = ['studio3d.suggest1', 'studio3d.suggest2', 'studio3d.suggest3']

function Card({ s, onChanged }: { s: StudioMeta; onChanged: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const act = (fn: () => Promise<unknown>) => { setMenu(false); void fn().then(onChanged) }
  const rename = (value: string) => {
    setEditing(false)
    const name = value.trim().slice(0, NAME_MAX)
    if (name && name !== s.name) void renameStudio(s.id, name).then(onChanged)
  }
  return (
    <div className="cr-s3-card" role="button" data-studio={s.id} onClick={() => !editing && open(studioHref(s.id), '_blank')}>
      <div className="cr-s3-cover">{s.cover ? <img src={s.cover} /> : <IconCube size={28} />}</div>
      {editing
        ? (
          <input
            className="cr-s3-rename"
            autoFocus
            defaultValue={s.name}
            maxLength={NAME_MAX}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(false) }}
          />
        )
        : <b onDoubleClick={(e) => { e.stopPropagation(); setEditing(true) }}>{s.name}</b>}
      <span>{day(s.created)}</span>
      <button ref={ref} className="cr-s3-more" title={t('home.more')} onClick={(e) => { e.stopPropagation(); setMenu(!menu) }}><IconMore size={16} /></button>
      <Popover anchor={ref.current} open={menu} onClose={() => setMenu(false)} placement="bottom" className="cr-zoom-menu">
        <div onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setMenu(false); setEditing(true) }}>{t('home.rename')}</button>
          <button onClick={() => act(() => duplicateStudio(s.id, t('node.copySuffix')))}>{t('home.duplicate')}</button>
          <button className="is-danger" onClick={() => { setMenu(false); if (confirm(t('studio3d.deleteConfirm', s.name))) act(() => deleteStudio(s.id)) }}>{t('home.delete')}</button>
        </div>
      </Popover>
    </div>
  )
}

export function StudioList() {
  const [studios, setStudios] = useState<StudioMeta[] | null>(null)
  const [prompt, setPrompt] = useState('')
  const [settings, setSettings] = useState<StudioSettings>({ aspect: '16:9', duration: 'auto' })
  const [busy, setBusy] = useState(false)
  const refresh = () => void listStudios().then(setStudios)
  useEffect(refresh, [])
  const start = async (text?: string) => {
    setBusy(true)
    const id = await createStudio(text ? text.slice(0, 30) : t('studio3d.untitled'), settings, text)
    location.assign(studioHref(id))
  }
  return (
    <div className="cr-s3-home">
      <h1>{t('studio3d.heroTitle')}</h1>
      <p className="cr-s3-sub">{t('studio3d.heroSubtitle')}</p>
      <div className="cr-s3-composer">
        <textarea
          value={prompt}
          placeholder={t('studio3d.promptPlaceholder')}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && prompt.trim()) { e.preventDefault(); void start(prompt.trim()) } }}
        />
        <div className="cr-s3-composer-row">
          <SettingsChips value={settings} onChange={setSettings} />
          <button className="cr-s3-go" disabled={!prompt.trim() || busy} onClick={() => void start(prompt.trim())}><IconSpark />{t('studio3d.generate')}</button>
        </div>
      </div>
      <div className="cr-s3-suggest">
        {SUGGESTIONS.map((k) => <button key={k} onClick={() => setPrompt(t(k))}>↳ {t(k)}</button>)}
      </div>
      <h2>{t('studio3d.mine')}</h2>
      <div className="cr-s3-grid">
        <div className="cr-s3-card is-new" role="button" onClick={() => void start()}>
          <div className="cr-s3-cover"><span className="cr-s3-newbox"><IconCube size={30} /></span></div>
          <b>{t('studio3d.newBlank')}</b>
        </div>
        {studios?.map((s) => <Card key={s.id} s={s} onChanged={refresh} />)}
      </div>
    </div>
  )
}
