import { useEffect, useState } from 'react'

import { refreshBot, saveSettings, useBot, type BotSettings } from '../bot'
import { notifySupported, setPrefs, usePrefs, type Autonomy } from '../prefs'
import { t } from '../../platform/i18n'
import { IconClose } from '../../ui/icons'
import '../../styles/agent.css'

const SWITCHES = ['enable-mcp', 'enable-bot', 'bot-enable-comfy-mcp', 'bot-web-search']
const FIELDS = ['bot-local-llm-url', 'bot-comfy-mcp-command']
const AUTONOMY: Autonomy[] = ['low', 'balanced', 'high']

export async function enableNotify(on: boolean) {
  if (on && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') return
  setPrefs({ notify: on, notifyTip: false })
}

function Switch({ title, desc, checked, disabled, onChange }: { title: string; desc: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`cr-pref${disabled ? ' is-disabled' : ''}`}>
      <span><b>{title}</b><small>{desc}</small></span>
      <span className="cr-switch"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span /></span>
    </label>
  )
}

export function BotSettingsDialog() {
  const { settingsOpen, settings, providers } = useBot()
  const prefs = usePrefs()
  const [draft, setDraft] = useState<BotSettings>({})
  const [error, setError] = useState('')
  useEffect(() => { if (settingsOpen) void refreshBot() }, [settingsOpen])
  useEffect(() => setDraft(settings), [settings])
  if (!settingsOpen) return null
  const close = () => useBot.setState({ settingsOpen: false })
  const save = () => void saveSettings(draft).then(refreshBot).then(close).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  const denied = notifySupported() && Notification.permission === 'denied'
  return (
    <div className="cr-dialog-mask" onClick={close}>
      <div className="cr-dialog cr-bot-settings" onClick={(e) => e.stopPropagation()}>
        <header><b>{t('director.settingsTitle')}</b><button onClick={close}><IconClose size={16} /></button></header>
        <div className="cr-form">
          <h4>{t('director.collab')}</h4>
          <Switch title={t('director.autoRun')} desc={t('director.autoRunDesc')} checked={prefs.runMode === 'auto'} onChange={(on) => setPrefs({ runMode: on ? 'auto' : 'ask' })} />
          <h4>{t('agent.autonomy.title')}</h4>
          <small className="cr-autonomy-desc">{t('agent.autonomy.desc')}</small>
          <div className="cr-autonomy" role="radiogroup" aria-label={t('agent.autonomy.select')}>
            {AUTONOMY.map((level) => (
              <button key={level} role="radio" aria-checked={prefs.autonomy === level} className={prefs.autonomy === level ? 'is-active' : ''} onClick={() => setPrefs({ autonomy: level })}>
                <b>{t(`agent.autonomy.${level}`)}</b><small>{t(`agent.autonomy.${level}Desc`)}</small>
              </button>
            ))}
          </div>
          <h4>{t('director.notifications')}</h4>
          <Switch
            title={t('director.browserNotify')}
            desc={!notifySupported() ? t('director.notifyUnsupported') : denied ? t('director.notifyDenied') : prefs.notify ? t('director.notifyOn') : t('director.notifyAsk')}
            checked={prefs.notify}
            disabled={!notifySupported() || denied}
            onChange={(on) => void enableNotify(on)}
          />
          <Switch title={t('director.sound')} desc={t('director.soundDesc')} checked={prefs.sound} onChange={(on) => setPrefs({ sound: on })} />
          <h4>{t('bot.agents')}</h4>
          {SWITCHES.map((key) => (
            <label key={key} className="cr-check"><input type="checkbox" checked={!!draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })} />{t(`bot.setting.${key}`)}</label>
          ))}
          {providers.map((p) => (
            <div key={p.id} className="cr-form-row">
              <span>{p.label}</span>
              <small title={p.detail}>{p.available ? p.version || t('bot.available') : p.detail || t('bot.unavailable')}</small>
            </div>
          ))}
          {FIELDS.map((key) => (
            <label key={key} className="cr-form-field">
              <span>{t(`bot.setting.${key}`)}</span>
              <input className="cr-side-search" value={String(draft[key] ?? '')} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
            </label>
          ))}
          {error && <div className="cr-notice is-error">{error}</div>}
          <button className="cr-nt-apply" onClick={save}>{t('bot.save')}</button>
        </div>
      </div>
    </div>
  )
}
