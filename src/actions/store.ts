import { create } from 'zustand'

import type { ActionDef } from '../actionkit/types'

export const useActions = create<{ list: ActionDef[]; open: boolean }>(() => ({ list: [], open: false }))

export const actionById = (id: string | undefined) => (id ? useActions.getState().list.find((a) => a.id === id) : undefined)

const OP_PREFIX = 'action:'

export const actionRef = (id: string): `action:${string}` => `action:${id}`

export const refId = (ref: string | undefined) => (ref?.startsWith(OP_PREFIX) ? ref.slice(OP_PREFIX.length) : undefined)

export function customData(id: string) {
  const def = actionById(id)
  return def ? { action: id, name: def.name } : { action: id }
}
