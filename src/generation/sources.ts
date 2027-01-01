import { loadActions } from '../actions/registry'
import { loadSources, useSources } from '../actions/sources'
import { onComfyEvent } from '../platform/comfy/ws'
import { loadWorkflowConfig } from './customWorkflows'

async function refresh() {
  const before = useSources.getState().workflows.map((w) => JSON.stringify(w))
  await Promise.all([loadSources(), loadActions()])
  if (useSources.getState().workflows.some((w) => !before.includes(JSON.stringify(w)))) await loadWorkflowConfig()
}

export const watchSources = () => onComfyEvent('comfyreel.sources', () => void refresh().catch(() => {}))
