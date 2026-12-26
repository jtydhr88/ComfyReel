import type { BotBlock } from '../bot'
import { lang, t } from '../../platform/i18n'
import '../../styles/agent.css'

interface ToolCard {
  app?: string
  effect?: string
  intent?: string
  title?: Record<string, string>
  name?: string
  description?: string
  params?: string[]
  replaces?: boolean
  each_time?: boolean
  code?: string
  target?: { name?: string; path?: string; unsaved?: boolean; writes?: string; steps?: string[]; documents?: string[]; packages?: string[] }
}

const cardOf = (b: BotBlock) => b as unknown as ToolCard

export const TOOL_KINDS = ['app_access', 'app_effect', 'app_save_op']

const ORDER = ['deny', 'always', 'chat', 'once', 'save']
const LISTS = ['steps', 'documents', 'packages'] as const

const known = (key: string, fallback: string, ...args: string[]) => {
  const text = t(key, ...args)
  return text === key ? fallback : text
}

export function toolAskTitle(b: BotBlock): string {
  const { app = '', effect, intent, title } = cardOf(b)
  const what = intent || (title?.[lang] ?? title?.en ?? '')
  if (b.kind === 'app_access') return t('toolAsk.access', b.prompt ?? '')
  if (b.kind === 'app_save_op') return t('toolAsk.saveOp', what, app)
  return known(`toolAsk.effect.${effect}`, b.prompt ?? '', app, what)
}

export const toolAskOption = (b: BotBlock, id: string, label: string) => known(`toolAsk.option.${b.kind === 'app_save_op' && id === 'deny' ? 'dontSave' : id}`, label)

export function ToolAsk({ b, onAnswer }: { b: BotBlock; onAnswer: (id: string) => void }) {
  const { target, name, description, params, replaces, each_time: everyTime, code } = cardOf(b)
  const lines = [
    b.kind === 'app_access' ? t('toolAsk.accessDetail', b.prompt ?? '') : '', b.kind === 'app_save_op' ? name : '', replaces ? t('toolAsk.replaces') : '', description,
    params?.length ? t('toolAsk.params', params.join(', ')) : '',
    target?.name, target?.path, target?.unsaved ? t('toolAsk.unsaved') : '', target?.writes ? t('toolAsk.writes', target.writes) : '',
    ...LISTS.map((key) => (target?.[key] ? t(`toolAsk.${key}`, target[key].join(', ') || t('toolAsk.none')) : '')),
    b.detail, everyTime ? t('toolAsk.everyTime') : '',
  ].filter(Boolean)
  const options = [...(b.options ?? [])].sort((x, y) => ORDER.indexOf(x.id) - ORDER.indexOf(y.id))
  return (
    <div className="cr-pask">
      <div className="cr-pask-q">{toolAskTitle(b)}</div>
      {lines.map((text, i) => <p key={i} className="cr-pask-line">{text}</p>)}
      {code && <pre className="cr-pask-detail">{code}</pre>}
      <footer>
        <span className="cr-gen-fill" />
        {options.map((o, i) => <button key={o.id} className={i === options.length - 1 ? 'is-primary' : ''} onClick={() => onAnswer(o.id)}>{toolAskOption(b, o.id, o.label)}</button>)}
      </footer>
    </div>
  )
}
