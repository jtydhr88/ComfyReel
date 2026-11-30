import { refId, useActions } from '../actions/store'
import { t } from '../platform/i18n'
import { toolLabel, toolName, type BotBlock } from './bot'

const ACTION_TOOLS = ['run_action', 'custom_action', 'add_node', 'update_node']

export function actionLabel(ref: unknown): string {
  const key = typeof ref === 'string' ? ref.trim() : ''
  const { list } = useActions.getState()
  const def = list.find((a) => a.id === key || a.id === refId(key)) ?? list.find((a) => a.name.toLowerCase() === key.toLowerCase())
  return def?.name ?? t('actions.anonymous')
}

const isActionRef = (text: string) => !!refId(text) || useActions.getState().list.some((a) => a.id === text)

const toolOf = (use: BotBlock) => (toolName(use.name) === 'apply_tool' && use.input?.tool ? String(use.input.tool) : '')

export function toolSubject(use: BotBlock): string {
  const tool = toolOf(use)
  if (tool) return refId(tool) ? actionLabel(tool) : toolLabel(tool)
  if (toolName(use.name) === 'run_action') return actionLabel(use.input?.action)
  return toolLabel(use.name)
}

export function toolArg(use: BotBlock): string {
  const input = use.input ?? {}
  const tool = toolOf(use)
  if (tool) return refId(tool) ? '' : toolSubject(use)
  if (toolName(use.name) === 'run_action') return ''
  if (ACTION_TOOLS.includes(toolName(use.name)) && input.action != null) return String(input.name ?? actionLabel(input.action)).slice(0, 60)
  return String(input.url ?? input.section ?? input.name ?? input.title ?? input.prompt ?? input.text ?? input.tool ?? input.action ?? '').slice(0, 60)
}

export const approvalDetail = (detail: string) => (isActionRef(detail) ? actionLabel(detail) : detail)
