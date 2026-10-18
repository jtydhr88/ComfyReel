import { vi } from 'vitest'

export function serveUserdata(files: Record<string, unknown>) {
  vi.mocked(fetch).mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin)
    if (url.pathname === '/api/userdata') {
      const dir = `${url.searchParams.get('dir')}/`
      return Response.json(Object.keys(files).filter((f) => f.startsWith(dir)).map((f) => f.slice(dir.length)))
    }
    if (!url.pathname.startsWith('/api/userdata/')) return new Response('', { status: 404 })
    const path = decodeURIComponent(url.pathname.slice('/api/userdata/'.length))
    if (init?.method === 'POST') {
      files[path] = JSON.parse(init.body as string)
      return Response.json({})
    }
    return path in files ? Response.json(files[path]) : new Response('', { status: 404 })
  })
}
