import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import { useBot, type BotChat, type BotMessage, type ProviderInfo } from '../bot'
import { ContextMeter } from './AgentContext'

it('leaves a chat whose next turn has begun for the end of that turn', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const compact = vi.fn(async () => Response.json({ error: 'the agent is busy; compress after this turn' }, { status: 409 }))
  vi.mocked(fetch).mockImplementation(compact)
  const last = { id: 'm', chat_id: 'c', role: 'assistant', blocks: [{ type: 'text', text: 'ok' }], status: 'done', created_at: 0, usage: { context_tokens: 95 } } as BotMessage
  const chat = { id: 'c', provider: 'p', busy: false } as BotChat
  useBot.setState({ chatId: 'c', chats: [chat], messages: [last], providers: [{ id: 'p', context_window: 100 } as ProviderInfo] })
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<ContextMeter />))
  await new Promise((done) => setTimeout(done, 20))
  expect(compact).toHaveBeenCalledTimes(1)
  await act(async () => useBot.setState({ chats: [{ ...chat, busy: true }] }))
  await act(async () => useBot.setState({ chats: [{ ...chat, busy: false }] }))
  expect(compact).toHaveBeenCalledTimes(2)
  act(() => root.unmount())
})
