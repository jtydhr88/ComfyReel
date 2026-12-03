import { shownName } from './derive'
import { upstream, useReel, withData } from './store'

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function renameNode(id: string, name: string) {
  const { nodes, edges, setGraph } = useReel.getState()
  const node = nodes.find((n) => n.id === id)
  if (!node || !name || name === shownName(node.data)) return
  const old = node.data.name
  const targets = new Set(edges.filter((e) => e.source === id).map((e) => e.target))
  setGraph(nodes.map((n) => {
    if (n.id === id) return withData(n, { name, nameKey: undefined })
    if (!old || !targets.has(n.id) || !n.data.prompt.includes(`@${old}`)) return n
    const names = upstream(n.id).map((u) => u.data.name).filter(Boolean).sort((a, b) => b.length - a.length).map(escape)
    return withData(n, { prompt: n.data.prompt.replace(new RegExp(`@(${names.join('|')})`, 'g'), (hit, found) => (found === old ? `@${name}` : hit)) })
  }), edges)
}
