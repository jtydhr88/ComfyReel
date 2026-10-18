import { nodeById, useReel } from '../../canvas/store'
import { describe, nodeFields, nodeOf, type Args } from '../command'

export default (args: Args) => {
  const node = nodeOf(args.id)
  const { patch, setGraph } = useReel.getState()
  patch(node.id, nodeFields(args, node.type!, node.data.settings))
  if (args.x != null || args.y != null) {
    const { nodes, edges } = useReel.getState()
    setGraph(nodes.map((n) => (n.id === node.id ? { ...n, position: { x: Number(args.x ?? n.position.x), y: Number(args.y ?? n.position.y) } } : n)), edges)
  }
  return describe(nodeById(node.id)!)
}
