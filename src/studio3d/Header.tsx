import { useRef, useState } from 'react'

import { t } from '../platform/i18n'
import { IconAspect, IconChevron, IconFilm, IconLogo, IconPanel, IconRedo, IconRotate, IconShot, IconUndo } from '../ui/icons'
import { Popover } from '../ui/Popover'
import { persist } from './agent'
import { ExportMenu, downloadPng } from './ExportMenu'
import { IconBlocking, IconMove, IconPanelRight, IconTimer } from './icons'
import { createStudio, deleteStudio, NAME_MAX, RATIOS, studioHref } from './projects'
import type { StudioStage, Tool } from './stage'
import { useStudio } from './state'
import { Versions } from './Versions'

interface Panels { monitors: boolean; assets: boolean; timeline: boolean }

interface Props { stage: StudioStage | null; panels: Panels; toggle: (k: keyof Panels) => void; tool: Tool; setTool: (t: Tool) => void }

function ProjectMenu({ stage }: { stage: StudioStage | null }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const meta = useStudio((s) => s.meta)
  const save = useStudio((s) => s.save)
  const settings = useStudio((s) => s.settings)
  const go = (href: string) => void persist(stage).then(() => location.assign(href))
  return (
    <>
      <button ref={ref} className="cr-s3-logo" onClick={() => setOpen(!open)}><IconLogo size={20} /><IconChevron /></button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} placement="bottom" className="cr-zoom-menu cr-s3-menu">
        <button onClick={() => go(location.pathname)}>{t('studio3d.menuHome')}</button>
        <button onClick={() => go(studioHref(null))}>{t('studio3d.menuAll')}</button>
        <button onClick={() => {
          setOpen(false)
          const tab = window.open('', '_blank')
          void createStudio(t('studio3d.untitled'), settings).then((id) => { if (tab) tab.location.href = studioHref(id) })
        }}>{t('studio3d.menuNew')}</button>
        <div className="cr-s3-menu-state">{t(`studio3d.save.${save}`)}</div>
        <button onClick={() => { setOpen(false); void persist(stage) }}>{t('studio3d.menuSave')}</button>
        <Versions />
        <button
          className="is-danger"
          onClick={() => { if (meta && confirm(t('studio3d.deleteConfirm', meta.name))) void deleteStudio(meta.id).then(() => location.assign(studioHref(null))) }}
        >
          {t('studio3d.menuDelete')}
        </button>
      </Popover>
    </>
  )
}

function Title() {
  const meta = useStudio((s) => s.meta)
  const [editing, setEditing] = useState(false)
  if (!meta) return null
  const rename = (value: string) => {
    setEditing(false)
    const name = value.trim().slice(0, NAME_MAX)
    if (name && name !== meta.name) useStudio.getState().set({ meta: { ...meta, name }, save: 'dirty' })
  }
  return editing
    ? (
      <input
        className="cr-s3-title-input"
        autoFocus
        defaultValue={meta.name}
        maxLength={NAME_MAX}
        onBlur={(e) => rename(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(false) }}
      />
    )
    : <b className="cr-s3-title" title={meta.name} onDoubleClick={() => setEditing(true)}>{meta.name}</b>
}

function AspectButton() {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const settings = useStudio((s) => s.settings)
  const mode = useStudio((s) => s.mode)
  const playing = useStudio((s) => s.playing)
  const blocked = mode !== 'compose' ? 'studio3d.aspectComposeOnly' : playing ? 'studio3d.aspectPauseFirst' : null
  return (
    <>
      <button ref={ref} className="cr-s3-tool" title={blocked ? t(blocked) : t('studio3d.aspect')} disabled={!!blocked} onClick={() => setOpen(!open)}><IconAspect /></button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} placement="bottom" className="cr-s3-pop">
        <div className="cr-s3-ratios">
          {RATIOS.map((r) => (
            <button
              key={r}
              className={r === settings.aspect ? 'is-active' : ''}
              onClick={() => { useStudio.getState().set({ settings: { ...settings, aspect: r }, save: 'dirty' }); setOpen(false) }}
            >
              {r}
            </button>
          ))}
        </div>
      </Popover>
    </>
  )
}

export function Header({ stage, panels, toggle, tool, setTool }: Props) {
  const mode = useStudio((s) => s.mode)
  const past = useStudio((s) => s.past.length)
  const future = useStudio((s) => s.future.length)
  const generating = useStudio((s) => s.generating)
  const ready = useStudio((s) => s.ready)
  const set = useStudio((s) => s.set)
  return (
    <>
      <div className="cr-s3-head">
        <div className="cr-s3-pill">
          <ProjectMenu stage={stage} />
          <Title />
          <button className={`cr-s3-tool${panels.monitors ? ' is-on' : ''}`} title={t('studio3d.monitors')} onClick={() => toggle('monitors')}><IconPanel size={18} /></button>
        </div>
        <button
          className={`cr-s3-tool${panels.timeline ? ' is-on' : ''}`}
          title={t(panels.timeline ? 'studio3d.hideTimeline' : 'studio3d.showTimeline')}
          onClick={() => toggle('timeline')}
        >
          <IconTimer />
        </button>
        <button className="cr-s3-tool" title={t('studio3d.capture')} disabled={!ready} onClick={() => stage && void downloadPng(stage)}><IconShot /></button>
        <AspectButton />
        <div className="cr-s3-pill">
          <button className="cr-s3-tool" title={t('studio3d.undo')} disabled={!past || generating} onClick={() => useStudio.getState().undo()}><IconUndo size={18} /></button>
          <button className="cr-s3-tool" title={t('studio3d.redo')} disabled={!future || generating} onClick={() => useStudio.getState().redo()}><IconRedo size={18} /></button>
        </div>
        {mode === 'compose' && (
          <div className="cr-s3-pill">
            <button className={`cr-s3-tool${tool === 'translate' ? ' is-on' : ''}`} title={t('studio3d.toolMove')} onClick={() => setTool('translate')}><IconMove /></button>
            <button className={`cr-s3-tool${tool === 'rotate' ? ' is-on' : ''}`} title={t('studio3d.toolRotate')} onClick={() => setTool('rotate')}><IconRotate /></button>
          </div>
        )}
      </div>
      <div className="cr-s3-modes">
        <button className={mode === 'compose' ? 'is-active' : ''} onClick={() => set({ mode: 'compose' })}><IconBlocking />{t('studio3d.modeCompose')}</button>
        <button className={mode === 'animation' ? 'is-active' : ''} onClick={() => set({ mode: 'animation', selected: null })}><IconFilm size={18} />{t('studio3d.modeAnimation')}</button>
      </div>
      <div className="cr-s3-right">
        <button className={`cr-s3-tool${panels.assets ? ' is-on' : ''}`} title={t('studio3d.assetsPanel')} onClick={() => toggle('assets')}><IconPanelRight /></button>
        <ExportMenu stage={stage} />
      </div>
      {generating && <div className="cr-s3-notice">{t('studio3d.generatingNotice')}</div>}
    </>
  )
}
