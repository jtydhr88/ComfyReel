import type { XYPosition } from '@xyflow/react'

import { BASE } from '../canvas/layout'
import { currentOutput, isEdit, isKind, kindOf, nodeById, useReel, type NodePatch, type ReelNode } from '../canvas/store'
import { EMOTIONS } from '../generation/generate'
import type { Kind } from '../generation/models'
import { defaultSettings, SETTING_KEYS, type Settings } from '../generation/settings'

export type Args = Record<string, any>

export type Handler = (args: Args) => unknown

export const TEXT_LIMIT = 2000

export function nodeOf(id: unknown): ReelNode {
  const node = nodeById(String(id))
  if (!node) throw new Error(`no node ${JSON.stringify(id)}; call get_canvas for ids`)
  return node
}

export function describe(n: ReelNode) {
  const { data } = n
  const out = currentOutput(n)
  const script = isKind(n, 'script') ? n.data.script : undefined
  return {
    id: n.id,
    type: kindOf(n),
    name: data.name,
    x: Math.round(n.position.x), y: Math.round(n.position.y),
    width: Math.round(n.measured?.width ?? BASE), height: Math.round(n.measured?.height ?? BASE),
    group: n.parentId,
    prompt: data.prompt || undefined,
    text: data.text ? data.text.slice(0, TEXT_LIMIT) : undefined,
    model: n.type === 'group' ? undefined : data.model,
    settings: n.type === 'group' || n.type === 'text' ? undefined : data.settings,
    tool: data.op && !isEdit(n) ? data.op : undefined,
    output: out ?? undefined,
    outputs: data.outputs.length || undefined,
    running: data.job ? true : undefined,
    error: data.error || undefined,
    script: script ? { title: script.title, shots: script.shots.length, characters: script.characters.map((c) => `${c.id} ${c.name}`) } : undefined,
  }
}

export function viewportCenter(): XYPosition {
  const { x, y, zoom } = useReel.getState().viewport
  return { x: (innerWidth / 2 - x) / zoom - BASE / 2, y: (innerHeight / 2 - y) / zoom - BASE / 2 }
}

function parseSettings(kind: Kind, raw: Args, current: Settings): Settings {
  const valid: readonly string[] = kind === 'video' ? [...SETTING_KEYS.video, 'camera'] : SETTING_KEYS[kind]
  const unknown = Object.keys(raw).filter((k) => !valid.includes(k))
  if (unknown.length) throw new Error(`unknown ${kind} settings ${unknown.join(', ')}; valid keys: ${valid.join(', ') || 'none'}`)
  const { camera, ...rest } = raw
  const emotion = raw.emotion && EMOTIONS.find((e) => e.toLowerCase() === String(raw.emotion).toLowerCase())
  return {
    ...current,
    ...rest,
    ...(raw.emotion && { emotion }),
    ...(camera !== undefined && { cameras: camera ? [String(camera)] : [] }),
  }
}

export function nodeFields(args: Args, kind: Kind, current: Settings = defaultSettings(kind)): NodePatch {
  const data: NodePatch = {}
  if (args.name != null) data.name = String(args.name)
  if (args.prompt != null) data.prompt = String(args.prompt)
  if (args.text != null) data.text = String(args.text)
  if (args.model != null) data.model = String(args.model)
  if (args.settings && typeof args.settings === 'object') {
    data.settings = parseSettings(kind, args.settings, current)
    data.aspect = undefined
  }
  return data
}
