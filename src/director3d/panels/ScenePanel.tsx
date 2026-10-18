import { useState } from 'react'

import { t } from '../../platform/i18n'
import { commit } from '../edit'
import { scene, useDirector } from '../store'
import { applyTemplate, TEMPLATES } from '../templates'
import { SceneTree } from './SceneTree'
import '../../styles/director3d.css'

export function ScenePanel() {
  const [tab, setTab] = useState<'edit' | 'template'>('edit')
  return (
    <>
      <div className="d3m-tabs">
        <button className={tab === 'edit' ? 'is-on' : ''} onClick={() => setTab('edit')}>{t('d3m.scene.edit')}</button>
        <button className={tab === 'template' ? 'is-on' : ''} onClick={() => setTab('template')}>{t('d3m.scene.template')}</button>
      </div>
      {tab === 'edit' ? <SceneTree /> : (
        <div className="d3m-templates">
          {TEMPLATES.map((id) => (
            <button key={id} onClick={() => {
              commit(applyTemplate(scene(), id, t('d3.cameraLabel', 1)))
              useDirector.getState().select([])
              setTab('edit')
            }}>
              <b>{t(`d3m.template.${id}`)}</b>
              <span>{t(`d3m.template.${id}.desc`)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
