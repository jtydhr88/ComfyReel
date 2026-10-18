import { groupSelection } from '../../canvas/commands'
import { useReel } from '../../canvas/store'
import { nodeOf, type Args } from '../command'

export default (args: Args) => {
  const ids = new Set((args.ids ?? []).map((id: string) => nodeOf(id).id))
  const { nodes, edges, setGraph } = useReel.getState()
  setGraph(nodes.map((n) => ({ ...n, selected: ids.has(n.id) })), edges)
  groupSelection()
  const group = useReel.getState().nodes.find((n) => n.type === 'group' && n.selected)
  if (group && args.name) useReel.getState().patch(group.id, { name: String(args.name) })
  return { id: group?.id }
}
