import { BASE } from '../../canvas/layout'
import { freeSpot, rightOf } from '../../canvas/placement'
import { editData, useReel, type NodePatch } from '../../canvas/store'
import type { Kind } from '../../generation/models'
import { defaultSettings } from '../../generation/settings'
import { nodeFields, nodeOf, viewportCenter, type Args } from '../command'
import { useAgentMode } from '../modes'

export default (args: Args) => {
  const kind = String(args.kind)
  const real: Kind = kind === 'edit' ? 'video' : (kind as Kind)
  if (!['text', 'image', 'video', 'audio', 'script'].includes(real)) throw new Error(`unknown kind ${kind}`)
  const near = args.near ? nodeOf(args.near) : null
  const at = args.x != null && args.y != null ? { x: Number(args.x), y: Number(args.y) } : near ? rightOf(near) : freeSpot(viewportCenter(), BASE, BASE)
  const data: NodePatch = { ...nodeFields(args, real), ...(kind === 'edit' ? editData(args.name ?? undefined) : {}) }
  if (args.url != null) {
    if (!['image', 'video', 'audio'].includes(kind) || !String(args.url).startsWith('/api/view?')) throw new Error('url must be an attached /api/view URL on an image, video or audio node')
    data.outputs = [String(args.url)]
  }
  const { preset } = useAgentMode.getState()
  if (real === 'script' && data.text && preset) data.settings = { ...defaultSettings(real), preset, ...data.settings }
  const { addNode, link } = useReel.getState()
  const id = addNode(real, at, data)
  for (const src of args.inputs ?? []) link(nodeOf(src).id, id)
  return { id }
}
