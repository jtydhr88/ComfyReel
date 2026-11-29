import type { ObjectInfo } from '../actionkit/types'
import { api } from '../platform/comfy/api'

let loading: Promise<ObjectInfo> | null = null

export function objectInfo(): Promise<ObjectInfo> {
  loading ??= api('/object_info').then(async (res) => {
    if (!res.ok) throw new Error(`/object_info failed: ${res.status}`)
    return (await res.json()) as ObjectInfo
  })
  loading.catch(() => { loading = null })
  return loading
}

export function reloadObjectInfo(): Promise<ObjectInfo> {
  loading = null
  return objectInfo()
}
