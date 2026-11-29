import { shortId } from '../id'
import type { PromptGraph } from './api'

const ROOT = 'comfyreel/'

/** `comfyreel/<kind>` becomes `comfyreel/<kind>_<token>`, so ComfyUI's counter never hands an old project's file name to a new result
 * after files were deleted. Prefixes outside comfyreel/ (a custom workflow's own Save node) move under it. */
export function uniquePrefix(prefix: string, token: string): string {
  const path = prefix.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.' && p !== '..').join('/') || 'output'
  return `${path.startsWith(ROOT) ? path : ROOT + path}_${token}`
}

/** A copy of the graph whose save nodes all write fresh names; one token per job. */
export function withUniqueOutputs(graph: PromptGraph, token = shortId()): PromptGraph {
  return Object.fromEntries(Object.entries(graph).map(([id, node]) => {
    const prefix = node.inputs.filename_prefix
    return [id, typeof prefix === 'string' ? { ...node, inputs: { ...node.inputs, filename_prefix: uniquePrefix(prefix, token) } } : node]
  }))
}
