import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'

import { initLocale } from '../../platform/i18n'
import { handleBotEvent, useBot, type BotBlock, type BotMessage } from '../bot'
import { Assistant } from './AgentMessages'

const call = (id: string, film: string): BotBlock => ({ type: 'tool_use', id, name: 'mcp__comfyreel__c2v_render', input: { film } })

it('says at the running step which frame a render is at', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await initLocale()
  const m: BotMessage = { id: 'm', chat_id: 'c', role: 'assistant', status: 'streaming', created_at: 0, blocks: [
    call('1', 'intro'), { type: 'tool_result', id: '1', status: 'success', text: '{}' }, call('2', 'intro'), call('3', 'outro'),
  ] }
  useBot.setState({ chatId: 'c', messages: [m] })
  const host = document.createElement('div')
  const root = createRoot(host)
  const Live = () => <Assistant m={useBot((s) => s.messages)[0]} />
  await act(async () => root.render(<Live />))
  const at = { event: 'turn_tool_progress', chat_id: 'c', message_id: 'm', name: 'c2v_render', input: { film: 'intro' } }
  const tell = (text: string) => act(async () => handleBotEvent({ ...at, text } as { event: string }))
  await tell('render of intro: node 19, frame 541 of 1026')
  expect(useBot.getState().messages[0].blocks.map((b) => !!b.progress)).toEqual([false, false, true, false])
  expect(host.textContent).toContain('Frame 541 of 1026')
  await tell("render of intro: waiting in ComfyUI's queue, 1 ahead")
  expect(host.textContent).not.toContain('Frame')
  act(() => root.unmount())
})
