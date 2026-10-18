import { useEffect, useState } from 'react'

import { sendMessage, useBot, type BotChat, type BotMessage } from '../agent/bot'
import { api } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { fill } from '../platform/prompt'
import { isEdit, nodeById, useReel, type EditNode, type ReelNode } from '../canvas/store'
import { IconArrowUp } from '../ui/icons'
import { onComfyEvent } from '../platform/comfy/ws'
import { agentBusy, inputsBySlot, modeOf, paramsOf, slotIssue, type AiEditParams, type AiMode } from './aiModes'
import { AiModePicker, AiParamsPicker } from './AiPickers'
import { useEdit } from './editStore'
import smartEdit from './prompts/smart-edit.md?raw'
import defaultSteps from './prompts/smart-edit-default.md?raw'
import skillSteps from './prompts/smart-edit-skill.md?raw'
import talkingSteps from './prompts/smart-edit-talking.md?raw'

const STEPS: Partial<Record<AiMode, string>> = { default: fill(defaultSteps), talking: fill(talkingSteps) }

export function editRequest(node: ReelNode, p: AiEditParams) {
  const inputs = inputsBySlot(node, p.mode).filter((x) => x.nodes.length).map(({ slot, nodes }) => `${slot.key}: ${nodes.map((n) => `${n.id} "${n.data.name}"`).join(', ')}`)
  return fill(smartEdit, {
    node: node.id,
    name: node.data.name,
    inputs: inputs.join('; ') || 'none',
    steps: STEPS[p.mode] ?? fill(skillSteps),
    ratio: p.ratio,
    resolution: p.resolution,
    length: p.duration ? `Target length about ${p.duration} seconds.` : 'Choose the length that fits the material.',
  })
}

async function settle(id: string) {
  const node = nodeById(id)
  const lock = isEdit(node) ? node.data.agentEditing : undefined
  if (!lock?.chat) return
  const res = await api(`/comfyreel/bot/chats/${lock.chat}`)
  if (!res.ok && res.status !== 404) return
  if (res.ok) {
    const { chat, messages } = (await res.json()) as { chat: BotChat; messages: (BotMessage & { parent_id?: string })[] }
    const reply = messages.find((m) => m.parent_id === lock.message)
    if (chat.busy && (!reply || reply.status === 'streaming')) return
  }
  const live = nodeById(id)
  if (isEdit(live) && live.data.agentEditing?.startedAt === lock.startedAt) useReel.getState().patch(id, { agentEditing: undefined })
}

export function useAgentDone(node: EditNode) {
  const chat = node.data.agentEditing?.chat
  useEffect(() => {
    if (!chat) return
    void settle(node.id)
    return onComfyEvent('comfyreel-bot', (e: { event: string; chat_id?: string }) => {
      if (e.event === 'turn_done' && e.chat_id === chat) void settle(node.id)
    })
  }, [chat, node.id])
}

export function AiEdit({ node }: { node: EditNode }) {
  useReel((s) => s.edges)
  const patch = useReel((s) => s.patch)
  const [error, setError] = useState('')
  const params = paramsOf(node)
  const busy = agentBusy(node)
  const issue = slotIssue(node, params.mode)
  const set = (part: Partial<AiEditParams>) => patch(node.id, { aiEdit: { ...params, ...part } })
  const text = node.data.prompt.trim()
  const send = async () => {
    const startedAt = Date.now()
    setError('')
    if (useEdit.getState().nodeId === node.id) useEdit.getState().close()
    patch(node.id, { settings: { ...node.data.settings, resolution: params.resolution }, agentEditing: { startedAt, chat: '' } })
    useBot.setState({ open: true })
    try {
      const message = await sendMessage(text, [], editRequest(node, params), modeOf(params.mode).skill)
      patch(node.id, { agentEditing: { startedAt, chat: message.chat_id, message: message.id } })
    } catch (e) {
      patch(node.id, { agentEditing: undefined })
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const note = busy ? t('aiEdit.busy') : error || issue
  return (
    <div className="cr-ai-edit">
      <textarea className="cr-gen-prompt" value={node.data.prompt} disabled={busy} placeholder={t('aiEdit.placeholder')} onChange={(e) => patch(node.id, { prompt: e.target.value })} />
      {note && <div className={`cr-ai-edit-note${error ? ' is-error' : ''}`}>{note}</div>}
      <div className="cr-ai-edit-bar">
        <AiModePicker value={params.mode} disabled={busy} onPick={(mode) => set({ mode })} />
        <AiParamsPicker params={params} disabled={busy} onChange={set} />
        <span className="cr-gen-fill" />
        <button className="cr-gen-go" title={text ? t('aiEdit.send') : t('aiEdit.needPrompt')} disabled={busy || !!issue || !text} onClick={() => void send()}><IconArrowUp /></button>
      </div>
    </div>
  )
}
