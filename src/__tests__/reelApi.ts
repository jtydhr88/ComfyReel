import { vi } from 'vitest'

type Json = Record<string, any>

export interface ProjectRow { data: Json; rev: number; name: string; cover: string; created: number; updated: number; trashed?: number; customCover?: boolean }

export interface Reel {
  projects: Record<string, ProjectRow>
  versions: Record<string, Json[]>
  studios: Record<string, Json>
  studioVersions: Record<string, Json[]>
  requests: { method: string; path: string; body?: Json }[]
}

const entry = (id: string, { data: _, ...row }: ProjectRow) => ({ id, ...row })

export function project(data: Json, rev = 0, extra: Partial<ProjectRow> = {}): ProjectRow {
  return { data: { ...data, rev }, rev, name: String(data.name ?? ''), cover: '', created: 1, updated: 1, ...extra }
}

export function serveReel(seed: Partial<Reel> = {}): Reel {
  const reel: Reel = { projects: {}, versions: {}, studios: {}, studioVersions: {}, ...seed, requests: [] }
  vi.mocked(fetch).mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Json : undefined
    reel.requests.push({ method, path: url.pathname + url.search, body })
    const [, kind, raw, sub, rawSub] = /^\/api\/comfyreel\/(projects|studios)(?:\/([^/]+))?(?:\/(versions|duplicate))?(?:\/([^/]+))?$/.exec(url.pathname) ?? []
    const id = raw && decodeURIComponent(raw)
    const vid = rawSub && decodeURIComponent(rawSub)
    const missing = () => Response.json({ error: 'not found' }, { status: 404 })
    if (kind === 'projects') {
      const row = id ? reel.projects[id] : undefined
      if (!id) {
        const trashed = url.searchParams.get('trashed') === '1'
        return Response.json({ projects: Object.entries(reel.projects).filter(([, r]) => !!r.trashed === trashed).map(([k, r]) => entry(k, r)) })
      }
      if (sub === 'versions') {
        const list = reel.versions[id] ??= []
        if (method === 'POST') {
          const v = { id: String(list.length + 1), created: list.length + 1, nodes: body!.project.nodes.length, label: body!.label, data: body!.project }
          list.unshift(v)
          return Response.json(v)
        }
        if (method === 'DELETE') reel.versions[id] = list.filter((v) => v.id !== vid)
        const found = list.find((v) => v.id === vid)
        if (vid && method === 'GET') return found ? Response.json(found.data) : missing()
        return Response.json({ versions: list.map(({ data: _, ...v }) => v) })
      }
      if (sub === 'duplicate') {
        if (!row) return missing()
        const copy = `copy-${Object.keys(reel.projects).length}`
        reel.projects[copy] = project({ ...row.data, name: body!.name }, 1)
        return Response.json(entry(copy, reel.projects[copy]))
      }
      if (method === 'GET') return row ? Response.json(row.data) : missing()
      if (method === 'DELETE') {
        delete reel.projects[id]
        return Response.json({ ok: true })
      }
      if (method === 'PUT') {
        if (row && row.rev !== body!.base) return Response.json({ error: 'conflict', rev: row.rev }, { status: 409 })
        const rev = (row?.rev ?? body!.base) + 1
        reel.projects[id] = project(body!.project, rev, { cover: row?.cover ?? '', created: row?.created ?? 1, updated: 2 })
        return Response.json(entry(id, reel.projects[id]))
      }
      if (!row) return missing()
      if (typeof body!.name === 'string') Object.assign(row, { name: body!.name, rev: row.rev + 1, data: { ...row.data, name: body!.name, rev: row.rev + 1 } })
      if ('trashed' in body!) row.trashed = body!.trashed ? Date.now() : undefined
      if ('cover' in body!) Object.assign(row, { cover: body!.cover ?? '', customCover: body!.cover !== null || undefined })
      return Response.json(entry(id, row))
    }
    if (kind === 'studios') {
      if (!id) return Response.json({ studios: Object.values(reel.studios).map((s) => s.meta) })
      if (sub === 'versions') {
        const list = reel.studioVersions[id] ??= []
        if (method === 'POST') list.unshift({ ...body, capturedAt: list.length + 1 })
        return method === 'POST' ? Response.json(list[0]) : Response.json({ versions: list })
      }
      if (method === 'PUT') {
        reel.studios[id] = { ...body, meta: { ...body!.meta, id, updated: 2 } }
        return Response.json(reel.studios[id].meta)
      }
      if (method === 'DELETE') delete reel.studios[id]
      return id in reel.studios ? Response.json(reel.studios[id]) : missing()
    }
    return new Response('[]', { status: url.pathname === '/api/userdata' ? 200 : 404 })
  })
  return reel
}
