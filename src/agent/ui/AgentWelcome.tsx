import { useBot } from '../bot'
import { options, PRESETS, useAgentMode, type Mode } from '../modes'
import { usePrefs } from '../prefs'
import { t } from '../../platform/i18n'
import { pickLocal } from './AgentComposer'
import { IconFilm, IconScript, IconWand } from '../../ui/icons'
import { IconArrowRight, IconCanvas, IconQuill } from './directorIcons'
import { RolePicker } from './DirectorRoles'
import '../../styles/agent.css'

const prefill = (text: string, mode?: Mode) => {
  useBot.setState({ draft: text })
  if (mode) useAgentMode.setState({ mode })
  setTimeout(() => document.querySelector<HTMLTextAreaElement>('.cr-agent .cr-gen-prompt')?.focus())
}

const SCENARIOS: [string, Mode, typeof IconFilm][] = [
  ['oneClickDrama', 'omni', IconFilm],
  ['oneClickFilm', 'omni', IconFilm],
  ['workflow', 'omni', IconCanvas],
  ['dramaScript', 'original', IconScript],
  ['filmScript', 'original', IconScript],
  ['novelDrama', 'adapt', IconQuill],
  ['camera', 'directing', IconWand],
  ['mv', 'omni', IconFilm],
  ['ad', 'omni', IconFilm],
  ['grid', 'omni', IconCanvas],
]

const TAGS: Record<Mode, string> = { omni: 'director.mode.omni', original: 'director.mode.script', adapt: 'director.mode.script', directing: 'director.mode.directing' }

function Scenarios() {
  return (
    <div className="cr-scenarios">
      <h4>{t('agent.scene.title')}</h4>
      <div>
        {SCENARIOS.map(([id, mode, Icon]) => (
          <button key={id} aria-label={t('agent.scene.select', t(`agent.scene.${id}`))} onClick={() => prefill(t(`agent.scene.${id}.prompt`), mode)}>
            <span className="cr-scenario-head"><Icon size={16} /><i>{t(TAGS[mode])}</i></span>
            <b>{t(`agent.scene.${id}`)}</b>
            <small>{t(`agent.scene.${id}.desc`)}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

export function Welcome() {
  const mode = useAgentMode((s) => s.mode)
  const showHot = usePrefs((s) => s.showHot)
  if (mode === 'original' && showHot) {
    return (
      <div className="cr-agent-empty">
        <IconQuill size={36} />
        <h3>{t('director.hotWelcome')}</h3>
        <div className="cr-hot-grid">
          {options('presets').map((name, i) => (
            <button key={name} onClick={() => { prefill(t('director.hotPrefill', name)); useAgentMode.setState({ setterOpen: { ...PRESETS[i] } }) }}><i>#{i + 1}</i>{name}</button>
          ))}
        </div>
      </div>
    )
  }
  if (mode === 'directing') {
    return (
      <div className="cr-agent-empty cr-directing-empty">
        <RolePicker />
        <div className="cr-role-starters">
          <button onClick={() => prefill(t('director.start.shotsPrompt'))}><IconFilm size={16} />{t('director.start.shots')}</button>
          <button onClick={() => prefill(t('director.start.storyboardPrompt'))}><IconScript size={16} />{t('director.start.storyboard')}</button>
        </div>
      </div>
    )
  }
  const starters: [typeof IconCanvas, string, () => void][] = [
    [IconCanvas, 'director.start.canvas', () => prefill(t('director.start.canvasPrompt'), 'omni')],
    [IconScript, 'director.start.original', () => useAgentMode.setState({ mode: 'original' })],
    [IconQuill, 'director.start.adapt', () => { useAgentMode.setState({ mode: 'adapt' }); pickLocal() }],
    [IconWand, 'director.start.optimize', () => prefill(t('director.start.optimizePrompt'), 'omni')],
  ]
  return (
    <div className="cr-agent-empty">
      <div className="cr-agent-orb" />
      <h3>{t('director.welcome')}</h3>
      <div className="cr-starters">
        {starters.map(([Icon, key, act]) => <button key={key} onClick={act}><Icon size={16} /><span>{t(key)}</span><IconArrowRight /></button>)}
      </div>
      <Scenarios />
    </div>
  )
}
