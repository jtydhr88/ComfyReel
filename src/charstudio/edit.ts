import { interrupt, queuePrompt, waitForFiles } from '../platform/comfy/queue'
import { withCutout } from '../generation/workflows'
import { editBase } from '../generation/base'

export const KEEP = 'Keep the same person and face identity, the same pose, framing, camera angle, lighting and plain background. Change nothing else.'

export async function editImage(image: string, prompt: string, reference?: string, onQueued?: (id: string, result: string) => void, size?: [number, number], cutout = false): Promise<string> {
  const { graph: g, result } = await editBase({ image, prompt, refs: reference ? [reference] : [], size, tool: 'charEdit' })
  g[result].inputs.filename_prefix = 'comfyreel/character'
  if (cutout) await withCutout(g, result)
  const id = await queuePrompt(g)
  onQueued?.(id, result)
  const [out] = await waitForFiles(id, result)
  return out
}

export const cancelEdit = (id: string) => interrupt(id)
