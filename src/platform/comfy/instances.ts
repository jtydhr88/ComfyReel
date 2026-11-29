import { create } from 'zustand'

import { api, send } from './api'
import { t } from '../i18n'
import { setLan, setTarget } from './queue'

export interface Instance { id: string; label: string; host: string; port: number; enabled: boolean }
export interface InstanceStatus { id: string; online: boolean; queue?: number; models?: string[]; error?: string }
export type InstanceFields = Partial<Omit<Instance, 'id'>>

interface InstancesState { instances: Instance[]; statuses: Record<string, InstanceStatus>; target: string }

export const useInstances = create<InstancesState>(() => ({ instances: [], statuses: {}, target: 'auto' }))

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await api(path, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error?.message ?? body.error ?? `${path} failed: ${res.status}`)
  return body as T
}

export async function refreshInstanceStatus() {
  const { statuses } = await json<{ statuses: InstanceStatus[] }>('/comfyreel/instances/status')
  useInstances.setState({ statuses: Object.fromEntries(statuses.map((s) => [s.id, s])) })
}

export async function loadInstances() {
  const [{ instances }, settings] = await Promise.all([
    json<{ instances: Instance[] }>('/comfyreel/instances'),
    json<Record<string, string | boolean>>('/comfyreel/settings'),
  ])
  const target = String(settings['generation-target'] ?? 'auto')
  setLan(instances.filter((i) => i.enabled).map((i) => i.id))
  setTarget(target)
  useInstances.setState({ instances, target })
  await refreshInstanceStatus()
}

export async function saveTarget(target: string) {
  await json('/comfyreel/settings', send('PUT', { 'generation-target': target }))
  setTarget(target)
  useInstances.setState({ target })
}

/** The host and port typed in the add row, which may also be a pasted URL or "host:port"; null when it is not an address. */
export function parseAddress(text: string, port: number): { host: string; port: number } | null {
  let url: URL
  try {
    url = new URL(text.includes('://') ? text : `http://${text}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const at = url.port ? Number(url.port) : port
  if (!/^[A-Za-z0-9._-]+$|^[0-9A-Fa-f:]+$/.test(host) || !Number.isInteger(at) || at < 1 || at > 65535) return null
  return { host, port: at }
}

/** Why a machine cannot be added as typed: a bad address, one already on the list, or a name the built-in choices use. */
export function addIssue(label: string, address: { host: string; port: number } | null, instances: Instance[]): string {
  if (!address) return t('instances.badAddress')
  if (instances.some((i) => i.host === address.host && i.port === address.port)) return t('instances.duplicate')
  const name = label.trim().toLowerCase()
  const builtIn = [t('runOn.auto'), t('runOn.local')].find((x) => x.toLowerCase() === name)
  return builtIn ? t('instances.reservedName', builtIn) : ''
}

export async function addInstance(fields: InstanceFields) {
  await json('/comfyreel/instances', send('POST', fields))
  await loadInstances()
}

export async function updateInstance(id: string, fields: InstanceFields) {
  await json(`/comfyreel/instances/${id}`, send('PATCH', fields))
  await loadInstances()
}

const removing = new Set<string>()

/** Deletes a LAN machine; a second click while the first delete is on its way is ignored, and one that is gone already counts as done. */
export async function removeInstance(id: string) {
  if (removing.has(id)) return
  removing.add(id)
  try {
    const res = await api(`/comfyreel/instances/${id}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404) throw new Error((await res.json().catch(() => ({}))).error ?? t('instances.deleteFailed'))
    await loadInstances()
  } finally {
    removing.delete(id)
  }
}

/** The names of run-on machines by id, as the user named them ('local' is this machine). */
export const hostNames = (ids: string[]) => ids.map((id) => (id === 'local' ? t('runOn.local') : useInstances.getState().instances.find((i) => i.id === id)?.label ?? id))

export type TargetOption = [id: string, label: string, hint?: string]

export function instanceState(status: InstanceStatus | undefined): string {
  if (!status) return t('instances.checking')
  return status.online ? t('instances.online', status.queue ?? 0) : t('instances.offline')
}

export function targetOptions(instances: Instance[], statuses: Record<string, InstanceStatus>): TargetOption[] {
  return [
    ['auto', t('runOn.auto')],
    ['local', t('runOn.local')],
    ...instances.filter((i) => i.enabled).map((i): TargetOption => [i.id, i.label, instanceState(statuses[i.id])]),
  ]
}
