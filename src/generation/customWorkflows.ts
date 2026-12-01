import { create } from 'zustand'

import { call, send, type PromptGraph } from '../platform/comfy/api'
import { readPref, writePref } from '../platform/comfy/userStore'
import { t } from '../platform/i18n'
import { asApiWorkflow, asModel, checkWorkflow, CUSTOM_ACTIONS, dropEmptySlots, fillWorkflow, findMarkers, outputOf, parseApiWorkflow, SLOT_MARKERS, specOf, type CustomAction, type CustomValues, type Markers } from './customMarkers'
import { missingNeeds, needText, type Need } from './customNeeds'
import { describeRoute, overridable, ROUTES, rulesText, type Own } from './routes'
import type { Built } from './ops'

const CONFIG = 'workflow-config'
const TOOLS = 'tool-workflows'

const url = (action: CustomAction, file = '') => `/comfyreel/custom-workflows/${action}${file && `/${encodeURIComponent(file)}`}`

type Config = Partial<Record<CustomAction, string>>
type Slots = Record<keyof typeof SLOT_MARKERS, number>

/** Feature -> workflow file, tool (route id) -> a workflow of its own from its base feature's files, and how many references the assigned reference-to-video workflow takes. */
export const useWorkflowConfig = create<{ config: Config; tools: Record<string, string>; open: boolean; refSlots: Slots | null }>(() => ({ config: {}, tools: {}, open: false, refSlots: null }))

const baseOf = (tool: string) => ROUTES.find((r) => r.id === tool && overridable(r))?.uses

export const listCustomWorkflows = async (action: CustomAction) => (await call<{ files: string[] }>(url(action)))?.files ?? []

export const readCustomWorkflow = (action: CustomAction, file: string) => call<PromptGraph>(url(action, file))

export async function loadWorkflowConfig() {
  const [config, tools] = await Promise.all([readPref<Config>(CONFIG, {}), readPref<Record<string, string>>(TOOLS, {})])
  const lists = new Map<CustomAction, Promise<string[]>>()
  const has = (action: CustomAction, file: string) => {
    if (!lists.has(action)) lists.set(action, listCustomWorkflows(action))
    return lists.get(action)!.then((files) => files.includes(file))
  }
  const present = await Promise.all(Object.entries(config).map(async ([action, file]) => (await has(action as CustomAction, file)) && [action, file]))
  const own = await Promise.all(Object.entries(tools).map(async ([tool, file]) => { const base = baseOf(tool); return !!base && (await has(base, file)) && [tool, file] }))
  useWorkflowConfig.setState({ config: Object.fromEntries(present.filter((e) => !!e)), tools: Object.fromEntries(own.filter((e) => !!e)) })
  await loadRefSlots()
}

async function loadRefSlots() {
  const file = useWorkflowConfig.getState().config.refVideo
  const graph = file ? await readCustomWorkflow('refVideo', file).catch(() => null) : null
  const markers = graph ? findMarkers(graph) : null
  useWorkflowConfig.setState({ refSlots: markers && { image: SLOT_MARKERS.image.filter((m) => markers[m]).length, video: SLOT_MARKERS.video.filter((m) => markers[m]).length, audio: SLOT_MARKERS.audio.filter((m) => markers[m]).length } })
}

/** The tools' own workflows that can be read, by tool. */
export async function ownWorkflows(tools: Record<string, string>): Promise<Record<string, Own>> {
  const rows = await Promise.all(Object.entries(tools).map(async ([tool, file]) => {
    const base = baseOf(tool)
    return [tool, { file, graph: (base && await readCustomWorkflow(base, file).catch(() => null)) || undefined }] as const
  }))
  return Object.fromEntries(rows)
}

/** Gives a tool a workflow of its own (a file of its base feature), or with null lets it follow the base feature again. */
export async function setToolWorkflow(tool: string, file: string | null) {
  const next = { ...useWorkflowConfig.getState().tools }
  if (file) next[tool] = file
  else delete next[tool]
  useWorkflowConfig.setState({ tools: next })
  await writePref(TOOLS, next)
}

/** The assigned custom workflows that can be read, by feature. */
export async function assignedGraphs(config: Config): Promise<Partial<Record<CustomAction, PromptGraph>>> {
  const rows = await Promise.all(Object.entries(config).map(async ([action, file]) => [action, await readCustomWorkflow(action as CustomAction, file).catch(() => null)] as const))
  return Object.fromEntries(rows.filter(([, graph]) => graph))
}

export async function setCustomWorkflow(action: CustomAction, file: string | null) {
  const next = { ...useWorkflowConfig.getState().config }
  if (file) next[action] = file
  else delete next[action]
  useWorkflowConfig.setState({ config: next })
  await writePref(CONFIG, next)
  if (action === 'refVideo') await loadRefSlots()
}

export async function saveCustomWorkflow(action: CustomAction, name: string, graph: PromptGraph): Promise<string> {
  const file = name.replace(/[\\/:*?"<>|]/g, '_').replace(/(\.api)?\.json$/i, '') + '.json'
  await call(url(action, file), send('PUT', graph))
  if (action === 'refVideo') await loadRefSlots()
  return file
}

export async function deleteCustomWorkflow(action: CustomAction, file: string) {
  if (useWorkflowConfig.getState().config[action] === file) await setCustomWorkflow(action, null)
  for (const [tool, own] of Object.entries(useWorkflowConfig.getState().tools)) if (own === file && baseOf(tool) === action) await setToolWorkflow(tool, null)
  await call(url(action, file), { method: 'DELETE' })
}

export type Adapt = (graph: PromptGraph, markers: Markers, result: string) => void

const MEDIA = ['image', 'image2', 'last', 'mask', 'video', 'audio'] as const

export async function customGraph(action: CustomAction, values: CustomValues, adapt?: Adapt): Promise<Built | null> {
  const file = useWorkflowConfig.getState().config[action]
  if (!file) return null
  const graph = await readCustomWorkflow(action, file)
  if (!graph) return null
  const { markers, errors } = checkWorkflow(graph, action)
  if (errors.length) throw new Error(`${file}: ${errors.join(' ')}`)
  const { required, optional, slots } = specOf(action)
  const filled = !slots && markers.image2 && !values.image2 ? { ...values, image2: values.image } : values
  for (const marker of [...MEDIA, ...(slots ? Object.values(SLOT_MARKERS).flat() : [])]) {
    if (values[marker] && !markers[marker]) throw new Error(t('customWorkflows.unusedInput', file, `@${marker}`))
    if (!slots && markers[marker] && !filled[marker] && [...required, ...optional].includes(marker)) throw new Error(t('customWorkflows.needsInput', file, `@${marker}`))
  }
  if (values.lyrics && !markers.lyrics) throw new Error(t('customWorkflows.unusedLyrics', file))
  fillWorkflow(graph, markers, filled)
  if (slots) dropEmptySlots(graph, markers, values)
  const result = outputOf(graph, markers)!
  adapt?.(graph, markers, result)
  return { graph, result }
}

export interface Resolved { graph: PromptGraph; markers: Markers; result: string; file: string }

/** The user's workflow for a feature (or the tool's own one), filled, when one is assigned and it has everything the caller needs;
 * null means use the built-in one. */
export async function resolveCustom(action: CustomAction, values: CustomValues, needs: Need[] = [], tool?: string): Promise<Resolved | null> {
  const { config, tools } = useWorkflowConfig.getState()
  const file = (tool && baseOf(tool) === action && tools[tool]) || config[action]
  const graph = file ? await readCustomWorkflow(action, file) : null
  if (!file || !graph) return null
  const { markers, errors } = checkWorkflow(graph, action)
  if (errors.length) throw new Error(`${file}: ${errors.join(' ')}`)
  const { required, optional } = specOf(action)
  const usable = [...required, ...optional]
  const media = MEDIA.filter((m) => m !== 'image2' && usable.includes(m)).map((m): Need => (values[m] ? m : `!${m}`))
  const missing = missingNeeds(graph, markers, [...needs, ...media, ...(values.image2 ? ['image2' as const] : [])])
  if (missing.length) {
    console.info(`ComfyReel: ${file} ${missing.map(needText).join(', ')}; the built-in workflow runs instead`)
    return null
  }
  fillWorkflow(graph, markers, markers.image2 && !values.image2 ? { ...values, image2: values.image } : values)
  return { graph, markers, result: outputOf(graph, markers)!, file }
}

export async function customModel(action: CustomAction, values: CustomValues, adapt?: Adapt): Promise<Built> {
  const built = await customGraph(action, values, adapt)
  if (!built) throw new Error(t('customWorkflows.gone', t(`customWorkflows.action.${action}`)))
  return built
}

export const tooManyRefs = () => new Error(t('customWorkflows.tooManyRefs'))

export function resizeTo(width: number, height: number): Adapt {
  return (graph, _markers, result) => {
    graph.cw_size = { class_type: 'ImageScale', inputs: { image: graph[result].inputs.images, upscale_method: 'lanczos', width, height, crop: 'disabled' } }
    graph[result].inputs.images = ['cw_size', 0]
  }
}

export function resizeVideoTo(width: number, height: number): Adapt {
  return (graph, markers, result) => {
    if (Array.isArray(graph[result].inputs.images)) return resizeTo(width, height)(graph, markers, result)
    Object.assign(graph, {
      cw_v1: { class_type: 'GetVideoComponents', inputs: { video: graph[result].inputs.video } },
      cw_v2: { class_type: 'ImageScale', inputs: { image: ['cw_v1', 0], upscale_method: 'lanczos', width, height, crop: 'disabled' } },
      cw_v3: { class_type: 'CreateVideo', inputs: { images: ['cw_v2', 0], audio: ['cw_v1', 1], fps: ['cw_v1', 2] } },
    })
    graph[result].inputs.video = ['cw_v3', 0]
  }
}

type Args = Record<string, unknown>

const usage = (feature: CustomAction) => (asModel(feature)
  ? { model: `custom:${feature}`, note: `shown as the extra model custom:${feature} next to the built-in ones; set a node's model to it (update_node) to use it` }
  : { note: 'used in place of the built-in workflow of this tool' })

function featureOf(args: Args): CustomAction {
  const feature = CUSTOM_ACTIONS.find((a) => a.id === args.feature)?.id
  if (!feature) throw new Error(`feature must be one of ${CUSTOM_ACTIONS.map((a) => a.id).join(', ')}`)
  return feature
}

async function workflowOf(feature: CustomAction, args: Args): Promise<PromptGraph> {
  if (args.workflow != null) return typeof args.workflow === 'string' ? parseApiWorkflow(args.workflow) : asApiWorkflow(args.workflow)
  const graph = typeof args.file === 'string' && args.file ? await readCustomWorkflow(feature, args.file) : null
  if (!graph) throw new Error(args.file ? `no workflow ${JSON.stringify(args.file)} for ${feature}; see action list` : 'give workflow (API-format JSON) or file')
  return graph
}

export async function customWorkflowCommand(args: Args): Promise<object> {
  const config = () => useWorkflowConfig.getState().config
  if (args.action === 'rules') return { rules: rulesText() }
  if (args.action === 'list') {
    const graphs = await assignedGraphs(config())
    const own = await ownWorkflows(useWorkflowConfig.getState().tools)
    return {
      tools: ROUTES.map((r) => describeRoute(r, config(), graphs, own[r.id])).map(({ id, name, workflow, notes }) => ({ id, tool: name, workflow, ...(notes.length ? { notes } : {}) })),
      features: await Promise.all(CUSTOM_ACTIONS.map(async ({ id, required, optional }) => ({
        id,
        use: asModel(id) ? 'model' : 'replaces',
        required: required.map((m) => `@${m}`),
        optional: optional.map((m) => `@${m}`),
        assigned: config()[id] ?? null,
        model: asModel(id) && config()[id] ? `custom:${id}` : null,
        files: await listCustomWorkflows(id),
      }))),
    }
  }
  if (args.action === 'check') {
    const feature = featureOf(args)
    const { markers, errors, warnings } = checkWorkflow(await workflowOf(feature, args), feature)
    return { ok: !errors.length, errors, warnings, markers }
  }
  if (args.action === 'install') {
    if (typeof args.name !== 'string' || !args.name) throw new Error('give a short name for the workflow file')
    const feature = featureOf(args)
    const graph = await workflowOf(feature, args)
    const { errors, warnings } = checkWorkflow(graph, feature)
    if (errors.length) return { installed: false, errors, warnings }
    const file = await saveCustomWorkflow(feature, args.name, graph)
    await setCustomWorkflow(feature, file)
    return { installed: true, file, assigned: feature, ...usage(feature), warnings }
  }
  if (args.action === 'assign' && typeof args.tool === 'string') {
    const base = baseOf(args.tool)
    if (!base) throw new Error(`tool must be one of ${ROUTES.filter(overridable).map((r) => r.id).join(', ')}`)
    if (typeof args.file !== 'string' || !args.file) {
      await setToolWorkflow(args.tool, null)
      return { tool: args.tool, file: null, follows: base }
    }
    const { errors } = checkWorkflow(await workflowOf(base, { file: args.file }), base)
    if (errors.length) return { assigned: false, errors }
    await setToolWorkflow(args.tool, args.file)
    return { tool: args.tool, file: args.file }
  }
  if (args.action === 'assign') {
    const feature = featureOf(args)
    if (typeof args.file !== 'string' || !args.file) {
      await setCustomWorkflow(feature, null)
      return { feature, file: null }
    }
    const { errors } = checkWorkflow(await workflowOf(feature, { file: args.file }), feature)
    if (errors.length) return { assigned: false, errors }
    await setCustomWorkflow(feature, args.file)
    return { feature, file: args.file, ...usage(feature) }
  }
  throw new Error('action must be rules, list, check, install or assign')
}
