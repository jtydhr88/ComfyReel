import { create } from 'zustand'

import { defaultProvider, useBot } from '../agent/bot'
import { t } from '../platform/i18n'
import { modelOf, modelsFor, SPEECH_MODELS, type ModelDef } from './models'
import { currentOutput, upstream, useReel, type ReelNode } from '../canvas/store'
import { STYLE_TARGETS, styleNodeOf } from './styleNode'

export type RefKind = 'image' | 'video' | 'audio'

export const REF_KINDS: RefKind[] = ['image', 'video', 'audio']

const WRITER_IMAGES = 9

export const useRefNotice = create<{ text: string; at: number }>(() => ({ text: '', at: 0 }))

const notify = (text: string) => useRefNotice.setState({ text, at: Date.now() })

const writerSees = () => useBot.getState().providers.find((p) => p.id === defaultProvider())?.attachments ?? true

const checked = (node: ReelNode) => !node.data.op && node.type !== 'group'

function refLimit(node: ReelNode, kind: RefKind): number {
  if (node.type === 'script' && kind === 'video') return writerSees() ? 1 : 0
  if (node.type === 'text' || node.type === 'script') return kind === 'image' && writerSees() ? WRITER_IMAGES : 0
  return modelOf(node.data.model)?.refs?.[kind] ?? 0
}

export function altModel(node: ReelNode, kind: RefKind): ModelDef | undefined {
  if (node.type === 'text' || node.type === 'script') return undefined
  const speech = SPEECH_MODELS.includes(node.data.model)
  return modelsFor(node.type!).find((m) => (m.refs?.[kind] ?? 0) > 0 && SPEECH_MODELS.includes(m.id) === speech)
}

const asRef = (n: ReelNode, kind: RefKind) => n.type === kind && n.data.op?.type !== 'motion'

export const accepted = (node: ReelNode) => REF_KINDS.filter((k) => !checked(node) || refLimit(node, k) > 0 || altModel(node, k))

export function refBlock(target: ReelNode, kind: RefKind): 'limit' | 'unsupported' | null {
  if (!checked(target)) return null
  const limit = refLimit(target, kind)
  if (upstream(target.id).filter((n) => asRef(n, kind)).length < limit) return null
  return limit ? 'limit' : 'unsupported'
}

export function admitRef(target: ReelNode, kind: RefKind): boolean {
  if (!checked(target)) return true
  const limit = refLimit(target, kind)
  const used = upstream(target.id).filter((n) => asRef(n, kind)).length
  if (used < limit) return true
  if (limit) {
    notify(t('refs.limit', limit))
    return false
  }
  const alt = altModel(target, kind)
  if (!alt) {
    notify(t('refs.unsupported'))
    return false
  }
  useReel.getState().patch(target.id, { model: alt.id })
  notify(t('refs.switched', alt.label))
  return true
}

function admitStyle(to: ReelNode | undefined): boolean {
  const reason = !to || !STYLE_TARGETS.includes(to.type!) ? 'p2.styleTarget' : styleNodeOf(to.id) ? 'p2.styleLimit' : ''
  if (reason) notify(t(reason))
  return !reason
}

export function admitLink(source: string, target: string): boolean {
  const { nodes, edges, setGraph } = useReel.getState()
  const from = nodes.find((n) => n.id === source)
  const to = nodes.find((n) => n.id === target)
  if (to?.type === 'style') return false
  if (from?.type === 'style') return admitStyle(to)
  const kind = from?.type as RefKind
  if (!from || !to || !REF_KINDS.includes(kind) || !asRef(from, kind) || edges.some((e) => e.source === source && e.target === target)) return true
  const at = useRefNotice.getState().at
  const ok = admitRef(to, kind)
  if (useRefNotice.getState().at !== at) setGraph(useReel.getState().nodes.map((n) => ({ ...n, selected: n.id === target })), useReel.getState().edges)
  return ok
}

export function unusedRefs(node: ReelNode): { kind: RefKind; count: number; limit: number }[] {
  if (!checked(node)) return []
  const ups = upstream(node.id)
  return REF_KINDS.map((kind) => ({ kind, count: ups.filter((n) => asRef(n, kind) && currentOutput(n)).length, limit: refLimit(node, kind) }))
    .filter(({ count, limit }) => count > limit)
}
