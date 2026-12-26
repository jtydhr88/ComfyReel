import { describe, expect, it } from 'vitest'

import { initLocale } from '../../platform/i18n'
import type { BotBlock, BotMessage } from '../bot'
import { items } from './AgentMessages'

const call = (id: string, name: string, status: string): BotBlock[] => [{ type: 'tool_use', id, name }, { type: 'tool_result', id, name, status, text: '' }]

const stepsOf = (blocks: BotBlock[]) => {
  const results = new Map(blocks.filter((b) => b.type === 'tool_result').map((b) => [b.id, b]))
  return items({ id: 'm', chat_id: 'c', role: 'assistant', blocks, status: 'done', created_at: 0 } as BotMessage, results)
    .flatMap((x) => ('steps' in x ? x.steps : [])).flatMap((s) => ('use' in s ? [s.use.name] : []))
}

describe('the steps of a reply', () => {
  it('leave out a tool of the agent program that the app refused, and keep the failures of the app and its packs', async () => {
    await initLocale()
    expect(stepsOf([
      ...call('1', 'PowerShell', 'error'), ...call('2', 'mcp__comfyreel__get_canvas', 'success'), ...call('3', 'mcp__comfyreel__c2v_render', 'error'), ...call('4', 'run_nodes', 'error'),
    ])).toEqual(['mcp__comfyreel__get_canvas', 'mcp__comfyreel__c2v_render', 'run_nodes'])
  })
})
