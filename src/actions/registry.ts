import { normalizeIo } from '../actionkit/io'
import type { ActionDef } from '../actionkit/types'
import { call, send } from '../platform/comfy/api'
import { setRuntimeOps } from '../tools/ops'
import { actionOpDef } from './ops'
import { useActions } from './store'

const URL = '/comfyreel/custom-actions'

export const normalized = (def: ActionDef): ActionDef => ({ ...def, io: normalizeIo(def.io), nodes: def.nodes ?? {} })

function setList(list: ActionDef[]) {
  setRuntimeOps(list.map(actionOpDef))
  useActions.setState({ list })
}

export async function loadActions() {
  const body = await call<{ actions: ActionDef[] }>(URL)
  setList((body?.actions ?? []).map(normalized))
}

export async function saveAction(def: ActionDef) {
  const clean = normalized(def)
  await call(`${URL}/${encodeURIComponent(clean.id)}`, send('PUT', clean))
  const { list } = useActions.getState()
  setList(list.some((a) => a.id === clean.id) ? list.map((a) => (a.id === clean.id ? clean : a)) : [...list, clean])
  return clean
}

export async function deleteAction(id: string) {
  await call(`${URL}/${encodeURIComponent(id)}`, { method: 'DELETE' })
  setList(useActions.getState().list.filter((a) => a.id !== id))
}
