import { t } from '../platform/i18n'
import { currentOutput, upstream, type EditNode, type ReelNode } from '../canvas/store'

export type AiMode = 'default' | 'explainer' | 'batchAd' | 'talking' | 'montage'
export interface AiEditParams { mode: AiMode; ratio: string; duration: number; resolution: string }
export interface AgentEditing { startedAt: number; chat: string; message?: string }

interface Slot { key: string; kind: ReelNode['type']; min: number; max: number }

export const AI_MODES: { id: AiMode; skill: string | null; slots: Slot[] }[] = [
  { id: 'default', skill: null, slots: [{ key: 'video', kind: 'video', min: 1, max: 30 }] },
  { id: 'explainer', skill: 'builtin:explainer-video', slots: [{ key: 'audio', kind: 'audio', min: 1, max: 1 }, { key: 'text', kind: 'text', min: 0, max: 10 }] },
  { id: 'batchAd', skill: 'builtin:batch-ad-variants', slots: [{ key: 'productImage', kind: 'image', min: 1, max: 10 }, { key: 'refVideo', kind: 'video', min: 1, max: 1 }] },
  { id: 'talking', skill: null, slots: [{ key: 'video', kind: 'video', min: 1, max: 30 }] },
  { id: 'montage', skill: 'builtin:beat-sync-montage', slots: [{ key: 'generatedVideo', kind: 'video', min: 5, max: 30 }] },
]

export const AI_RATIOS = ['21:9', '16:9', '9:16', '1:1', '4:3', '3:4']
export const AI_RESOLUTIONS = ['480P', '720P', '1080P']
export const MAX_DURATION = 300
const DEFAULTS: AiEditParams = { mode: 'default', ratio: '16:9', duration: 30, resolution: '720P' }
export const PRESET_PARAMS: Partial<Record<AiMode, Partial<AiEditParams>>> = { talking: { resolution: '1080P', duration: 90 } }
const STALE_MS = 3600_000

export const paramsOf = (node: EditNode): AiEditParams => ({ ...DEFAULTS, ...node.data.aiEdit })
export const modeOf = (id: AiMode) => AI_MODES.find((m) => m.id === id) ?? AI_MODES[0]
export const agentBusy = (node: EditNode) => !!node.data.agentEditing && Date.now() - node.data.agentEditing.startedAt < STALE_MS
export const summary = (p: AiEditParams) => [p.ratio, p.resolution, p.duration ? `${p.duration}s` : t('aiEdit.auto')].join(' · ')

const ready = (n: ReelNode) => (n.type === 'text' ? !!n.data.text.trim() : !!currentOutput(n))

export function inputsBySlot(node: ReelNode, mode: AiMode) {
  const inputs = upstream(node.id).filter(ready)
  return modeOf(mode).slots.map((slot) => ({ slot, nodes: inputs.filter((n) => n.type === slot.kind) }))
}

export function slotIssue(node: ReelNode, mode: AiMode): string {
  for (const { slot, nodes } of inputsBySlot(node, mode)) {
    const label = t(`aiEdit.slot.${slot.key}`)
    if (nodes.length < slot.min) return t('aiEdit.missing', label, slot.min)
    if (nodes.length > slot.max) return t('aiEdit.tooMany', label, slot.max)
  }
  return ''
}
