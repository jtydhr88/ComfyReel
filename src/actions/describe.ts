import { primaryInput } from '../actionkit/io'
import { unlink } from '../actionkit/link'
import { newActionId } from '../actionkit/rebind'
import { surfaceOf } from '../actionkit/surface'
import type { ActionDef } from '../actionkit/types'
import { t } from '../platform/i18n'
import { madeKind } from './kinds'
import { normalized } from './registry'

export function whereShown(def: ActionDef): string {
  const surface = surfaceOf(def)
  if (surface === 'node') return t('actions.where.node')
  const kind = surface === 'model' ? madeKind(def) : primaryInput(def.io)?.kind
  return t(`actions.where.${surface}`, kind ? t(`actionkit.kind.${kind}`) : '')
}

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function asImported(data: unknown, taken: string[]): ActionDef | null {
  const raw = data as Partial<ActionDef> | null
  if (!raw || raw.version !== 1 || typeof raw.name !== 'string' || !raw.name.trim() || !raw.io || !raw.workflow || typeof raw.workflow !== 'object') return null
  const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) && !taken.includes(raw.id) ? raw.id : newActionId()
  return normalized(unlink({ ...(raw as ActionDef), id }))
}
