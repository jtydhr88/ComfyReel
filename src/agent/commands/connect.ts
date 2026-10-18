import { edgeId, useReel } from '../../canvas/store'
import { nodeOf, type Args } from '../command'

export default (args: Args) => {
  const pairs: [string, string][] = (args.links ?? []).map((l: Args) => [nodeOf(l.source).id, nodeOf(l.target).id])
  const { link, edges, nodes, setGraph } = useReel.getState()
  if (args.remove) {
    const drop = new Set(pairs.map(([s, d]) => edgeId(s, d)))
    setGraph(nodes, edges.filter((e) => !drop.has(edgeId(e.source, e.target))))
  } else for (const [s, d] of pairs) link(s, d)
  return { links: pairs.length }
}
