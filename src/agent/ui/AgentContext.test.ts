import { describe, expect, it, vi } from 'vitest'

import type { BotMessage } from '../bot'

vi.mock('../../platform/i18n', () => ({ t: (key: string) => key }))
vi.mock('../../styles/agent.css', () => ({}))

const { usedRatio } = await import('./AgentContext')

const reply = (usage: BotMessage['usage']): BotMessage => ({ id: 'm', chat_id: 'c', role: 'assistant', blocks: [{ type: 'text', text: 'ok' }], status: 'done', created_at: 0, usage })

describe('usedRatio', () => {
  it('measures against the agent window', () => {
    expect(usedRatio([reply({ context_tokens: 50_000 })], 200_000)).toBe(0.25)
  })

  it('prefers the window the turn reported', () => {
    expect(usedRatio([reply({ context_tokens: 96_000, context_window: 960_000 })], 200_000)).toBe(0.1)
    expect(usedRatio([reply({ context_tokens: 96_000, context_window: 960_000 })], 0)).toBe(0.1)
  })

  it('has nothing to show without a window', () => {
    expect(usedRatio([reply({ context_tokens: 50_000 })], 0)).toBeNull()
  })
})
