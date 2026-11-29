import { describe, expect, it, vi } from 'vitest'

import { addIssue, parseAddress, removeInstance } from './instances'

describe('parseAddress', () => {
  it('takes a plain host with the port field', () => {
    expect(parseAddress('192.168.0.168', 8188)).toEqual({ host: '192.168.0.168', port: 8188 })
    expect(parseAddress('spark2.local', 8190)).toEqual({ host: 'spark2.local', port: 8190 })
  })

  it('reads the host and port out of a pasted URL or host:port', () => {
    expect(parseAddress('http://192.168.0.168:8189/', 8188)).toEqual({ host: '192.168.0.168', port: 8189 })
    expect(parseAddress('192.168.0.168:8190', 8188)).toEqual({ host: '192.168.0.168', port: 8190 })
    expect(parseAddress('[::1]:8188', 1)).toEqual({ host: '::1', port: 8188 })
  })

  it('refuses text that is not an address and ports out of range', () => {
    expect(parseAddress('not a host!!', 8188)).toBeNull()
    expect(parseAddress('10.0.0.1', 99999)).toBeNull()
    expect(parseAddress('10.0.0.1', 0)).toBeNull()
  })
})

describe('addIssue', () => {
  const lan = [{ id: 'a', label: 'Render node', host: '192.168.0.86', port: 8280, enabled: true }]

  it('passes a new machine and names a bad or registered address', () => {
    expect(addIssue('Spark', { host: '192.168.0.140', port: 8188 }, lan)).toBe('')
    expect(addIssue('', null, lan)).toBe('instances.badAddress')
    expect(addIssue('', { host: '192.168.0.86', port: 8280 }, lan)).toBe('instances.duplicate')
  })

  it('refuses the names of the built-in choices', () => {
    expect(addIssue(' runOn.local ', { host: '10.0.0.2', port: 8188 }, lan)).toBe('instances.reservedName')
    expect(addIssue('runOn.auto', { host: '10.0.0.2', port: 8188 }, lan)).toBe('instances.reservedName')
  })
})

describe('removeInstance', () => {
  it('sends one delete for a double click and takes a gone machine as removed', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      if (init?.method === 'DELETE') return new Response(JSON.stringify({ error: 'LAN instance x not found' }), { status: 404 })
      if (url.includes('/status')) return Response.json({ statuses: [] })
      if (url.includes('/settings')) return Response.json({})
      return Response.json({ instances: [] })
    }))
    await Promise.all([removeInstance('x'), removeInstance('x')])
    expect(calls.filter((c) => c.startsWith('DELETE'))).toHaveLength(1)
    vi.unstubAllGlobals()
  })
})
