import { describeAction } from '../actionkit/agent'
import { outputNodesOf, widgetsOf } from '../actionkit/catalog'
import { checkAction, readWorkflow } from '../actionkit/check'
import { defaultInputLabel, emptyIo, normalizeIo } from '../actionkit/io'
import { suggestIo } from '../actionkit/markers'
import { createAction, rebind, withIo } from '../actionkit/rebind'
import type { ActionDef, ActionIo, ObjectInfo, PromptGraph } from '../actionkit/types'
import { objectInfo } from '../actions/objectInfo'
import { deleteAction, saveAction } from '../actions/registry'
import { findAction } from './actionTools'
import type { Args } from './command'

const ACTION_RULES = [
  'A custom action wraps an API-format ComfyUI workflow (in ComfyUI: Workflow > Export (API)) with a name, inputs, params and outputs.',
  'inspect {workflow} lists the widgets that can be exposed (node, input, kind image|video|audio|model|text|param, type, value, range or choices)',
  'and the output nodes, plus a suggested io read from @markers in node titles (@image, @image2, @mask, @video, @audio, @prompt, @save).',
  'save {workflow, name, description, io} stores a new action; io is {inputs: [{node, input, label?, required?, prompt? (the main prompt, text only),',
  'random? (INT only: a new value each run), role? "mask"}], outputs: [{node, label?}]}; without io the suggested one is used.',
  'Media inputs are required unless required is false. The first output is the result; each output kind appears once (image and images may both).',
  'save {action, ...} updates that action: a new workflow is matched to the bound nodes by class and title, and inputs it cannot match are listed.',
  'Where it shows: with no required media input it is the extra model action:<id> of the image, video or audio nodes its first output makes;',
  'with one it is in the toolbar of nodes of that kind and apply_tool takes tool action:<id>; with two or more it is a custom node.',
  'Every action can be a custom node: add_node kind custom with action <id>, or run_action. Links into a custom node fill its inputs by kind',
  'in order (top to bottom); linked text fills the main prompt first, then the other text inputs. delete {action} removes an action.',
].join(' ')

function graphOf(args: Args): PromptGraph {
  if (args.workflow == null) throw new Error('give workflow: the API-format workflow JSON (an object of node id -> {class_type, inputs})')
  const read = readWorkflow(args.workflow)
  if ('problem' in read) throw new Error(read.problem.text)
  return read.graph
}

function ioFrom(raw: unknown, graph: PromptGraph, info: ObjectInfo): ActionIo {
  const spec = (raw && typeof raw === 'object' ? raw : {}) as { inputs?: Args[]; outputs?: Args[] }
  const widgets = widgetsOf(graph, info)
  const outs = outputNodesOf(graph, info)
  let io = emptyIo()
  for (const it of spec.inputs ?? []) {
    const w = widgets.find((x) => x.node === String(it.node) && x.input === String(it.input))
    if (!w) throw new Error(`node ${it.node} has no widget ${it.input} to expose; inspect lists them`)
    const entry = { kind: w.kind, ptype: w.ptype, props: w.props, default: w.value, ...it, node: w.node, input: w.input, label: it.label ?? defaultInputLabel(io, w) }
    io = normalizeIo({ inputs: [...io.inputs, entry], outputs: [] })
  }
  const outputs = (spec.outputs ?? []).map((it) => {
    const o = outs.find((x) => x.node === String(it.node))
    if (!o) throw new Error(`node ${it.node} is not an output node; inspect lists them`)
    return { kind: o.kind, ...it, node: o.node, label: it.label ?? (o.customTitle || o.title) }
  })
  return normalizeIo({ inputs: io.inputs, outputs })
}

async function inspect(args: Args) {
  const graph = graphOf(args)
  const info = await objectInfo()
  const suggested = suggestIo(graph, info)
  return {
    inputs: widgetsOf(graph, info).map((w) => ({ node: w.node, input: w.input, kind: w.kind, type: w.ptype, title: w.title, value: w.value, ...w.props })),
    outputs: outputNodesOf(graph, info).map((o) => ({ node: o.node, kind: o.kind, title: o.title })),
    suggested,
    problems: checkAction({ workflow: graph, io: suggested }, info).map((p) => p.text),
  }
}

async function save(args: Args) {
  const info = await objectInfo()
  const old = args.action == null ? undefined : findAction(args.action)
  const named = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : ''
  if (!old && !named) throw new Error('give name: the action name shown to the user')
  let def: ActionDef
  let unmatched: string[] = []
  if (old) {
    const next = args.workflow == null ? null : rebind(old, graphOf(args))
    def = next?.def ?? old
    unmatched = next ? [...next.unmatched, ...next.unmatchedOutputs].map((it) => it.label) : []
  } else {
    const graph = graphOf(args)
    def = createAction({ name: named, workflow: graph, io: suggestIo(graph, info) })
  }
  if (args.io != null) def = withIo(def, ioFrom(args.io, def.workflow, info))
  if (named) def = { ...def, name: named }
  if (args.description != null) def = { ...def, description: String(args.description).trim() || undefined }
  const problems = checkAction(def, info)
  if (problems.some((p) => p.level === 'error')) return { saved: false, problems: problems.map((p) => p.text), ...(unmatched.length ? { unmatched } : {}) }
  const saved = await saveAction(def)
  return { saved: true, action: describeAction(saved), warnings: problems.map((p) => p.text) }
}

export async function customActionCommand(args: Args): Promise<object> {
  if (args.op === 'rules') return { rules: ACTION_RULES }
  if (args.op === 'inspect') return inspect(args)
  if (args.op === 'save') return save(args)
  if (args.op === 'delete') {
    const def = findAction(args.action)
    await deleteAction(def.id)
    return { deleted: def.id, name: def.name }
  }
  throw new Error('op must be rules, inspect, save or delete')
}
