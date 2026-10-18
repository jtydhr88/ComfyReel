export type PromptGraph = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>

export interface FileRef { filename: string; subfolder: string; type: string }

function comfyUser(): string | null {
  try { return localStorage.getItem('Comfy.userId') } catch { return null }
}

export function api(path: string, init?: RequestInit) {
  const user = comfyUser()
  const headers = new Headers(init?.headers)
  if (user) headers.set('Comfy-User', user)
  return fetch(`/api${path}`, { ...init, headers })
}

export const send = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const res = await api(path, { cache: 'no-store', ...init })
  if (res.status === 404) return null
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `${path} failed: ${res.status}`)
  return body as T
}

const userFile = (path: string) => `/userdata/${encodeURIComponent(path)}`

export async function readUserJson<T>(path: string, fallback: T): Promise<T> {
  const res = await api(userFile(path), { cache: 'no-store' })
  if (res.status === 404) return fallback
  if (!res.ok) throw new Error(`read ${path} failed: ${res.status}`)
  return res.json()
}

export async function writeUserJson(path: string, data: unknown) {
  const res = await api(`${userFile(path)}?overwrite=true&full_info=false`, { method: 'POST', body: JSON.stringify(data) })
  if (!res.ok) throw new Error(`save ${path} failed: ${res.status}`)
}

export async function deleteUserFile(path: string) {
  await api(userFile(path), { method: 'DELETE' })
}

export function viewUrl(ref: FileRef): string {
  return `/api/view?${new URLSearchParams({ filename: ref.filename, subfolder: ref.subfolder, type: ref.type })}`
}

export function annotated(src: string): string {
  const q = new URL(src, location.origin).searchParams
  const sub = q.get('subfolder')
  return `${sub ? `${sub}/` : ''}${q.get('filename')} [${q.get('type') || 'input'}]`
}

export async function uploadFile(file: Blob, name: string): Promise<string> {
  const body = new FormData()
  body.append('image', file, name)
  body.append('subfolder', 'comfyreel')
  body.append('type', 'input')
  const res = await api('/upload/image', { method: 'POST', body })
  if (!res.ok) throw new Error(`upload failed: ${res.status}`)
  const data = await res.json()
  return viewUrl({ filename: data.name, subfolder: data.subfolder ?? 'comfyreel', type: data.type ?? 'input' })
}

export async function loadWorkflow(name: string): Promise<PromptGraph> {
  const res = await fetch(`/comfyreel/workflows/${encodeURIComponent(name)}`)
  if (!res.ok) throw new Error(`workflow ${name} not found`)
  return res.json()
}

export async function loadNamed<T extends string>(workflow: string, ...names: T[]): Promise<{ graph: PromptGraph; id: Record<T, string> }> {
  const graph = await loadWorkflow(workflow)
  const ids = Object.keys(graph)
  const id = Object.fromEntries(names.map((name) => {
    const found = ids.find((k) => graph[k]._meta?.title === `@${name}`)
    if (!found) throw new Error(`workflow ${workflow} has no node titled @${name}`)
    return [name, found]
  }))
  return { graph, id: id as Record<T, string> }
}

let modelPaths: Record<string, string> = {}

export async function loadModelPaths() {
  const res = await fetch('/comfyreel/model-paths')
  modelPaths = res.ok ? await res.json() : {}
}

export const modelPath = (name: string) => modelPaths[name] ?? name

export function withModelPaths(prompt: PromptGraph): PromptGraph {
  return Object.fromEntries(Object.entries(prompt).map(([id, node]) => [id, {
    ...node,
    inputs: Object.fromEntries(Object.entries(node.inputs).map(([k, v]) => [k, typeof v === 'string' && v in modelPaths ? modelPaths[v] : v])),
  }]))
}
