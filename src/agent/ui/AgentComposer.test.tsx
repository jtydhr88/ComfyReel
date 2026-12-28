import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'

import { useAgentMode } from '../modes'
import { useBot, type ProviderInfo } from '../bot'
import { startPrefs, usePrefs } from '../prefs'
import { Composer } from './AgentComposer'

const original = vi.mocked(fetch).getMockImplementation()!
let answer: () => Promise<Response>
let host: HTMLDivElement

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname
    if (path === '/api/comfyreel/bot/chats') return answer()
    if (path.endsWith('/send')) return Response.json({ user_message: { id: 'm', chat_id: 'c' } })
    return original(input, init)
  })
  useBot.setState({ chatId: null, chats: [], draft: 'make it rain', providers: [{ id: 'p', label: 'P', available: true, models: [] as string[] } as ProviderInfo] })
  useAgentMode.setState({ attached: [{ id: '', name: 'sky.png', kind: 'image', src: '/sky.png' }] })
  host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<Composer />))
  return () => {
    act(() => root.unmount())
    vi.mocked(fetch).mockImplementation(original)
  }
})

const box = () => host.querySelector('textarea')!
const send = () => act(async () => host.querySelector<HTMLButtonElement>('.cr-gen-go')!.click())

it.each([
  ['the agent is off', () => Promise.resolve(Response.json({ error: 'the agent is off' }, { status: 403 }))],
  ['Failed to fetch', () => Promise.reject(new TypeError('Failed to fetch'))],
])('keeps the message and what is attached to it when it does not go out: %s', async (error, reply) => {
  answer = reply
  await send()
  expect(host.querySelector('.cr-notice.is-error')?.textContent).toBe(error)
  expect(box().value).toBe('make it rain')
  expect(box().readOnly).toBe(false)
  expect(useAgentMode.getState().attached).toHaveLength(1)
})

it('holds the message until the server has it and empties the composer then', async () => {
  let release!: (r: Response) => void
  answer = () => new Promise((done) => { release = done })
  await send()
  expect(box().value).toBe('make it rain')
  expect(box().readOnly).toBe(true)
  await act(async () => release(Response.json({ chat: { id: 'c', project: '', user: '', provider: 'p' } })))
  expect(box().value).toBe('')
  expect(useAgentMode.getState().attached).toEqual([])
})

it('sends the sub-agents switch with each message, off at first, and remembers it', async () => {
  const bodies: Record<string, unknown>[] = []
  answer = async () => Response.json({ chat: { id: 'c', project: '', user: '', provider: 'p' } })
  const reply = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input instanceof Request ? input.url : input).endsWith('/send')) bodies.push(JSON.parse(String(init!.body)))
    return reply(input, init)
  })
  const box = () => host.querySelector<HTMLButtonElement>('.cr-gen-bar [aria-pressed]')!
  expect(box().getAttribute('aria-pressed')).toBe('false')
  await send()
  await act(async () => box().click())
  await act(async () => useBot.setState({ draft: 'again' }))
  await send()
  expect(bodies.map((b) => b.subagents)).toEqual([false, true])
  expect(usePrefs.getState().subagents).toBe(true)
  useBot.setState({ subagents: false })
  await act(async () => startPrefs()())
  expect(box().getAttribute('aria-pressed')).toBe('true')
  await act(async () => box().click())
})
