import { afterEach, describe, expect, it, vi } from 'vitest'

const original = vi.mocked(fetch).getMockImplementation()

afterEach(() => {
  vi.mocked(fetch).mockImplementation(original!)
  vi.useRealTimers()
})

/** A local ComfyUI that keeps `p1` running for `polls` queue reads, and a LAN machine whose job `p9` stops after one read. */
function serve(polls: number) {
  const sent: string[] = []
  let reads = 0
  let lanReads = 0
  vi.mocked(fetch).mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    sent.push(path)
    if (path === '/api/queue') return Response.json({ queue_running: reads++ < polls ? [[0, 'p1']] : [], queue_pending: [] })
    if (path === '/api/comfyreel/remote/active/spark/p9') return Response.json({ active: lanReads++ < 1 })
    return Response.json({})
  })
  return sent
}

describe('untilStopped', () => {
  it('waits until the machines no longer list the cancelled jobs, sending the interrupt again for one that runs on', async () => {
    vi.useFakeTimers()
    const sent = serve(9)
    const { untilStopped } = await import('./queue')
    let done = false
    void untilStopped(['p1', 'srv:spark:p9']).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(9000)
    expect(done).toBe(false)
    expect(sent.filter((p) => p === '/api/comfyreel/remote/active/spark/p9')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(9000)
    expect(done).toBe(true)
    expect(sent).toContain('/api/interrupt')
  })

  it('treats a machine that does not answer as still running the job', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch).mockImplementation(async () => new Response('down', { status: 502 }))
    const { untilStopped } = await import('./queue')
    let done = false
    void untilStopped(['srv:spark:p9']).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(6000)
    expect(done).toBe(false)
    vi.mocked(fetch).mockImplementation(async () => Response.json({ active: false }))
    await vi.advanceTimersByTimeAsync(3000)
    expect(done).toBe(true)
  })
})
