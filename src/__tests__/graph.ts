import type { Edge } from '@xyflow/react'
import { expect } from 'vitest'

import type { PromptGraph } from '../platform/comfy/api'
import { modelsFor, type Kind } from '../generation/models'
import { defaultSettings } from '../generation/settings'
import type { Built } from '../generation/ops'
import { chainDef } from '../generation/chains'
import { useReel, type NodeOf, type NodePatch, type ReelNode } from '../canvas/store'

export const media = (name: string, w = 1280, h = 720, d = 5) => `/api/view?filename=${name}&subfolder=comfyreel&type=output&w=${w}&h=${h}&d=${d}`

const isLink = (v: unknown): v is [string, number] => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number'

function links(graph: PromptGraph): [string, string, [string, number]][] {
  return Object.entries(graph).flatMap(([id, node]) => Object.entries(node.inputs).filter(([, v]) => isLink(v)).map(([k, v]) => [id, k, v as [string, number]]))
}

export function expectWired({ graph, result }: Built) {
  expect(graph[result], `result node ${result}`).toBeDefined()
  for (const [id, node] of Object.entries(graph)) {
    expect(node.class_type, `${id} class_type`).toBeTruthy()
    for (const [key, value] of Object.entries(node.inputs)) expect(value, `${id}.${key}`).not.toBeUndefined()
  }
  for (const [id, key, [from, slot]] of links(graph)) {
    expect(graph[from], `${id}.${key} -> ${from}`).toBeDefined()
    expect(slot, `${id}.${key} slot`).toBeGreaterThanOrEqual(0)
  }
}

export async function expectBuilt(built: Built, node: ReelNode) {
  if (!built.chain) return expectWired(built)
  const def = chainDef(built.chain.kind)
  expect(def, `chain ${built.chain.kind}`).toBeDefined()
  const done: string[][] = []
  for (let i = 0; i < built.chain.steps; i++) {
    expectWired(await def!.step(node, built.chain, i, done))
    done.push([media(`step${i}.mp4`)])
  }
}

export const classes =(graph: PromptGraph) => Object.values(graph).map((n) => n.class_type)

export function named(graph: PromptGraph, name: string) {
  const nodes = Object.values(graph).filter((n) => n._meta?.title === `@${name}`)
  expect(nodes, `@${name}`).toHaveLength(1)
  return nodes[0]
}

export function node<K extends Kind>(kind: K, data: NodePatch = {}, y = 0): NodeOf<K> {
  return {
    id: `${kind}-${y}-${Math.random().toString(36).slice(2, 7)}`,
    type: kind,
    position: { x: 0, y },
    data: { name: `${kind} ${y}`, prompt: '', model: modelsFor(kind)[0]?.id ?? '', settings: defaultSettings(kind), outputs: [], current: 0, text: '', job: null, error: '', ...data },
  } as NodeOf<K>
}

export function canvas<T extends ReelNode>(target: T, sources: ReelNode[] = []) {
  const edges: Edge[] = sources.map((s) => ({ id: `e-${s.id}-${target.id}`, source: s.id, target: target.id }))
  useReel.setState({ nodes: [...sources, target], edges })
  return target
}
