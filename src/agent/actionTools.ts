import { describeAction, parseRunArgs } from '../actionkit/agent'
import { problemText } from '../actionkit/check'
import { promptInput } from '../actionkit/io'
import { acceptsKind, surfaceOf } from '../actionkit/surface'
import type { ActionDef, ActionValues, MediaKind } from '../actionkit/types'
import { applyAction } from '../actions/apply'
import { outKind } from '../actions/kinds'
import { nodeMissing } from '../actions/node'
import { actionById, actionRef, customData, refId, useActions } from '../actions/store'
import { placeNode } from '../canvas/placement'
import { isMotion, nodeById, useReel, type NodePatch, type ReelNode } from '../canvas/store'
import { canGenerate } from '../generation/generate'
import { run } from '../generation/jobs'
import { fieldsPatch } from '../motion/fields'
import { nodeOf, viewportCenter, type Args } from './command'

export function findAction(ref: unknown): ActionDef {
  const key = typeof ref === 'string' ? ref.trim() : ''
  const { list } = useActions.getState()
  const def = list.find((a) => a.id === key || a.id === refId(key)) ?? list.find((a) => a.name.toLowerCase() === key.toLowerCase())
  if (!def) throw new Error(`no custom action ${JSON.stringify(ref)}; call list_actions for ids`)
  return def
}

export const listActions = () => ({
  actions: useActions.getState().list.map((def) => ({ ...describeAction(def), tool: actionRef(def.id) })),
  note: 'run one with run_action, or add_node kind custom with action <id>; a model action also shows as model action:<id> in list_models',
})

export function argValues(def: ActionDef, params: unknown, prompt?: unknown): ActionValues {
  const { values, problems } = parseRunArgs(def, { params: params && typeof params === 'object' ? params as Args : {}, prompt })
  const bad = problems.filter((p) => p.level === 'error' && p.code !== 'missingValue')
  if (bad.length) throw new Error(bad.map((p) => problemText(p)).join(' '))
  const own = promptInput(def.io)
  if (own) delete values[own.key]
  return values
}

function bindings(def: ActionDef, inputs: unknown): { nodes: ReelNode[]; bind: Record<string, string> } {
  if (inputs == null) return { nodes: [], bind: {} }
  if (Array.isArray(inputs)) return { nodes: inputs.map(nodeOf), bind: {} }
  if (typeof inputs !== 'object') throw new Error('inputs must be a list of node ids or an object of input name -> node id')
  const parsed = parseRunArgs(def, { inputs: inputs as Args })
  const bad = parsed.problems.filter((p) => p.code === 'unknownName')
  if (bad.length) throw new Error(bad.map((p) => problemText(p)).join(' '))
  const bind = Object.fromEntries(Object.entries(parsed.inputs).map(([key, id]) => [key, nodeOf(id).id]))
  return { nodes: Object.values(bind).map(nodeOf), bind }
}

const started = (id: string) => {
  const node = nodeById(id)!
  if (!canGenerate(node)) return { started: false, missing: node.type === 'custom' ? nodeMissing(node, findAction(node.data.action)) : undefined }
  void run(id)
  return { started: true }
}

function asTool(def: ActionDef, nodes: ReelNode[], bind: Record<string, string>): ReelNode | null {
  if (surfaceOf(def) !== 'tool' || nodes.length !== 1 || Object.keys(bind).length) return null
  const kind = outKind(nodes[0])
  return kind && kind !== 'text' && acceptsKind(def, kind as MediaKind) ? nodes[0] : null
}

export function runAction(args: Args) {
  const def = findAction(args.action)
  const values = argValues(def, args.params, args.prompt)
  const { nodes, bind } = bindings(def, args.inputs)
  const prompt = args.prompt == null ? '' : String(args.prompt)
  const source = asTool(def, nodes, bind)
  const { addNode, link, patch } = useReel.getState()
  const id = source ? applyAction(source, def, values, false) : addNode('custom', viewportCenter(), { ...customData(def.id), values, bind })
  if (prompt) patch(id, { prompt })
  if (!source) for (const n of nodes) link(n.id, id)
  const at = placeNode(id, nodes[0] ? { near: nodes[0] } : { at: viewportCenter() })
  return { id, x: at.x, y: at.y, kind: nodeById(id)!.type, ...started(id) }
}

export function customFields(args: Args): NodePatch {
  if (args.action == null) return {}
  const def = findAction(args.action)
  return { action: def.id, values: argValues(def, args.params, args.prompt), ...(args.name == null ? { name: def.name } : {}) }
}

export function paramsPatch(node: ReelNode, args: Args): NodePatch {
  if (args.follow != null && !isMotion(node)) throw new Error('follow only applies to a Motion node')
  if (isMotion(node) && (args.params != null || args.follow != null)) return fieldsPatch(node, args.params, args.follow)
  const patch: NodePatch = node.type === 'custom' && args.action != null ? customFields({ ...args, name: node.data.name }) : {}
  if (args.params == null) return patch
  const def = actionById(node.type === 'custom' ? patch.action ?? node.data.action : refId(node.data.model))
  if (!def) throw new Error('params only apply to a Motion node, a custom node or a node whose model is a custom action')
  return { ...patch, values: { ...(patch.action ? {} : node.data.values), ...argValues(def, args.params) } }
}