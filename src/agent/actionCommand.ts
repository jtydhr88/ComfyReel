import { describeAction } from '../actionkit/agent'
import { AUTHORING_RULES, inspectWorkflow, saveDraft, workflowFrom } from '../actionkit/authoring'
import { unlink } from '../actionkit/link'
import { objectInfo } from '../actions/objectInfo'
import { deleteAction, saveAction } from '../actions/registry'
import { findAction } from './actionTools'
import type { Args } from './command'

const ACTION_RULES = [
  AUTHORING_RULES,
  'Where it shows: with no required media input it is the extra model action:<id> of the image, video or audio nodes its first output makes;',
  'with one it is in the toolbar of nodes of that kind and apply_tool takes tool action:<id>; with two or more it is a custom node.',
  'Every action can be a custom node: add_node kind custom with action <id>, or run_action. Links into a custom node fill its inputs by kind',
  'in the order they were linked; linked text fills the main prompt first, then the other text inputs.',
].join(' ')

async function save(args: Args) {
  const old = args.action == null ? undefined : findAction(args.action)
  const { def, problems, unmatched } = saveDraft({ old, workflow: args.workflow, name: args.name, description: args.description, io: args.io }, await objectInfo())
  if (problems.some((p) => p.level === 'error')) return { saved: false, problems: problems.map((p) => p.text), ...(unmatched.length ? { unmatched } : {}) }
  const saved = await saveAction(args.workflow == null ? def : unlink(def))
  return { saved: true, action: describeAction(saved), warnings: problems.map((p) => p.text) }
}

export async function customActionCommand(args: Args): Promise<object> {
  if (args.op === 'rules') return { rules: ACTION_RULES }
  if (args.op === 'inspect') return inspectWorkflow(workflowFrom(args.workflow), await objectInfo())
  if (args.op === 'save') return save(args)
  if (args.op === 'delete') {
    const def = findAction(args.action)
    await deleteAction(def.id)
    return { deleted: def.id, name: def.name }
  }
  throw new Error('op must be rules, inspect, save or delete')
}
