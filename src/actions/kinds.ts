import { primaryOutput } from '../actionkit/io'
import { resultKind } from '../actionkit/surface'
import type { ActionDef, OutputKind } from '../actionkit/types'
import { currentOutput, type ReelNode } from '../canvas/store'
import { actionById } from './store'

export type OutKind = Exclude<OutputKind, 'images'>

export const madeKind = (def: ActionDef): OutKind | undefined => resultKind(primaryOutput(def.io)?.kind)

export const isMediaOut = (kind: OutKind | undefined): kind is 'image' | 'video' | 'audio' => kind === 'image' || kind === 'video' || kind === 'audio'

export function outKind(node: ReelNode): OutKind | undefined {
  if (node.type === 'custom') {
    const def = actionById(node.data.action)
    return def && madeKind(def)
  }
  if (node.type === 'text' || node.type === 'memo') return 'text'
  return node.type === 'image' || node.type === 'video' || node.type === 'audio' ? node.type : undefined
}

export const carriesText = (node: ReelNode) => outKind(node) === 'text'

export const textOf = (node: ReelNode) => (node.type === 'custom' ? currentOutput(node) ?? '' : node.data.text)
