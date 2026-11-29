import { isLink } from './infer.mjs'

const ANNOTATED = / \[(input|output|temp)\]$/
const LENIENT = /COMFY_|^\*$/
const FILE_INPUTS = { LoadImage: 'image', LoadImageMask: 'image', LoadVideo: 'file', LoadAudio: 'audio', VHS_LoadVideo: 'video' }

const options = (spec) => (Array.isArray(spec?.[0]) ? spec[0] : spec?.[0] === 'COMBO' ? spec[1]?.options : null)
const typeOf = (spec) => (Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0])

function typesMatch(sent, wanted) {
  if (!sent || !wanted || LENIENT.test(sent) || LENIENT.test(wanted)) return true
  const a = sent.split(',')
  const b = wanted.split(',')
  return a.some((t) => b.includes(t) || t === '*')
}

function error(type, message, details, name) {
  return { type, message, details, extra_info: { input_name: name } }
}

function reachable(graph, info) {
  const seen = new Set()
  const visit = (id) => {
    if (seen.has(id) || !graph[id]) return
    seen.add(id)
    for (const v of Object.values(graph[id].inputs ?? {})) if (isLink(v)) visit(v[0])
  }
  for (const [id, node] of Object.entries(graph)) if (info[node.class_type]?.output_node) visit(id)
  return seen
}

export function validatePrompt(graph, { info, hasFile }) {
  const nodeErrors = {}
  const add = (id, err) => {
    const node = graph[id]
    nodeErrors[id] ??= { errors: [], dependent_outputs: [], class_type: node?.class_type }
    nodeErrors[id].errors.push(err)
  }
  if (!graph || typeof graph !== 'object' || !Object.keys(graph).length) {
    return { error: { type: 'invalid_prompt', message: 'Cannot execute because the prompt is empty', details: '', extra_info: {} }, node_errors: {} }
  }
  for (const [id, node] of Object.entries(graph)) {
    if (!info[node?.class_type]) {
      return {
        error: { type: 'missing_node_type', message: `Node '${node?.class_type}' not found. The custom node may not be installed.`, details: `Node ID '#${id}'`, extra_info: { node_id: id, class_type: node?.class_type } },
        node_errors: {},
      }
    }
  }
  const used = reachable(graph, info)
  let outputs = 0
  for (const [id, node] of Object.entries(graph)) {
    if (!used.has(id)) continue
    const def = info[node?.class_type]
    if (def.output_node) outputs++
    const specs = { ...def.input?.required, ...def.input?.optional }
    for (const name of Object.keys(def.input?.required ?? {})) {
      const spec = def.input.required[name]
      if (LENIENT.test(String(typeOf(spec)))) continue
      if (!(name in node.inputs)) add(id, error('required_input_missing', 'Required input is missing', name, name))
    }
    for (const [name, v] of Object.entries(node.inputs ?? {})) {
      const spec = specs[name]
      if (!spec) continue
      if (isLink(v)) {
        const src = graph[v[0]]
        const srcDef = info[src?.class_type]
        if (!src) {
          add(id, error('bad_linked_input', 'Bad linked input, must be a length-2 list of [string, int]', `${name}: node ${v[0]} does not exist`, name))
          continue
        }
        const sent = srcDef?.output?.[v[1]]
        if (srcDef && sent === undefined) add(id, error('bad_linked_input', 'Output index out of range', `${name}: ${src.class_type} has no output ${v[1]}`, name))
        else if (!typesMatch(sent, typeOf(spec))) add(id, error('return_type_mismatch', 'Return type mismatch between linked nodes', `${name}, received_type(${sent}) mismatch input_type(${typeOf(spec)})`, name))
        continue
      }
      const type = typeOf(spec)
      const opts = options(spec)
      if (opts && typeof v === 'string') {
        if (FILE_INPUTS[node.class_type] === name) {
          if (!hasFile(v)) add(id, error('custom_validation_failed', 'Invalid file', `${name}: ${v}`, name))
        } else if (!opts.includes(v) && !ANNOTATED.test(v)) {
          add(id, error('value_not_in_list', 'Value not in list', `${name}: '${v}' not in ${JSON.stringify(opts.slice(0, 12))}`, name))
        }
      } else if (type === 'INT' || type === 'FLOAT') {
        const n = Number(v)
        const cfg = spec[1] ?? {}
        if (!Number.isFinite(n)) add(id, error('invalid_input_type', `Failed to convert an input value to a ${type} value`, `${name}, ${v}`, name))
        else if (cfg.min !== undefined && n < cfg.min) add(id, error('value_smaller_than_min', `Value ${n} smaller than min of ${cfg.min}`, `${name}`, name))
        else if (cfg.max !== undefined && n > cfg.max) add(id, error('value_bigger_than_max', `Value ${n} bigger than max of ${cfg.max}`, `${name}`, name))
      } else if (type === 'BOOLEAN' && typeof v !== 'boolean') {
        add(id, error('invalid_input_type', 'Failed to convert an input value to a BOOLEAN value', `${name}, ${v}`, name))
      }
    }
  }
  if (!outputs) return { error: { type: 'prompt_no_outputs', message: 'Prompt has no outputs', details: '', extra_info: {} }, node_errors: {} }
  if (Object.keys(nodeErrors).length) {
    return { error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '', extra_info: {} }, node_errors: nodeErrors }
  }
  return null
}
