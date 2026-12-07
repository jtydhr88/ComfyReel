import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { t } from '../../../platform/i18n'
import type { Built } from '../../../generation/ops'
import { checkWorkflow, fillWorkflow, outputOf } from '../../../generation/customMarkers'
import { readCustomWorkflow, useWorkflowConfig } from '../../../generation/customWorkflows'
import { exactly, maskWindow, pasted, saved, sourceWindow, type Ref, type Window } from './pieces'
import type { ClipPlan } from './plan'

const ACTION = 'applyEdit'
const GROW = 8
const FEATHER = 9

/**
 * The user's workflow for applying an edit, when one is assigned and fits this edit: a workflow that takes a mask needs one, so a
 * whole-clip edit with no changed area found runs the built-in route instead.
 */
export async function usableCustom(masked: boolean): Promise<string | null> {
  const file = useWorkflowConfig.getState().tools.subjectModify
  const graph = file ? await readCustomWorkflow(ACTION, file) : null
  if (!file || !graph) return null
  const { markers, errors } = checkWorkflow(graph, ACTION)
  if (errors.length) throw new Error(`${file}: ${errors.join(' ')}`)
  if (markers.mask && graph[markers.mask].class_type !== 'LoadVideo') throw new Error(t('ce.customMask', file))
  if (markers.mask && !masked) {
    console.info(`ComfyReel: ${file} takes a mask and this edit has no area; the built-in route runs instead`)
    return null
  }
  return file
}

const isLink = (v: unknown): v is Ref => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number'

/** The workflow's nodes under ids of their own, so ComfyReel's steps around it cannot clash with them. */
function apart(graph: PromptGraph): PromptGraph {
  const id = (k: string) => `u_${k}`
  return Object.fromEntries(Object.entries(graph).map(([k, n]) => [id(k), {
    ...n,
    inputs: Object.fromEntries(Object.entries(n.inputs).map(([name, v]) => [name, isLink(v) ? [id(v[0]), v[1]] : v])),
  }]))
}

/**
 * The apply step on the user's workflow: it is filled (@video, @image, @mask, @prompt, @frames, @seconds, @size) and its result is fitted
 * to the source like the built-in route's: cut or padded to the clip's frames, at its size, pasted through the faded mask, with its sound.
 */
export async function customApply(plan: ClipPlan, mask: string | null): Promise<Built> {
  const file = plan.custom!
  const raw = await readCustomWorkflow(ACTION, file)
  if (!raw) throw new Error(t('customWorkflows.gone', t(`customWorkflows.action.${ACTION}`)))
  const { markers, errors } = checkWorkflow(raw, ACTION)
  if (errors.length) throw new Error(`${file}: ${errors.join(' ')}`)
  const [width, height] = plan.size
  fillWorkflow(raw, markers, {
    video: annotated(plan.video), image: annotated(plan.edited), prompt: plan.prompt, frames: plan.frames, seconds: plan.frames / plan.fps, width, height,
    ...(markers.mask && mask ? { mask: annotated(mask) } : {}),
  })
  const out = `u_${outputOf(raw, markers)!}`
  const g = apart(raw)
  const result = g[out]
  delete g[out]
  let frames: Ref
  if (isLink(result.inputs.images)) frames = result.inputs.images
  else {
    g.cv = { class_type: 'GetVideoComponents', inputs: { video: result.inputs.video } }
    frames = ['cv', 0]
  }
  const win: Window = { from: 0, n: plan.frames, grid: plan.frames }
  sourceWindow(g, plan.video, win)
  const fitted = exactly(g, 'fit', frames, plan.frames)
  const hard = mask ? maskWindow(g, mask, win) : null
  const back = pasted(g, fitted, win, plan.size, hard, GROW, FEATHER)
  return { graph: g, result: saved(g, back, plan.audio, true) }
}
