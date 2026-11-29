import type { OutputKind } from '../actionkit/types'
import { rightOf } from '../canvas/placement'
import { nodeById, useReel } from '../canvas/store'

export type Pullable = Exclude<OutputKind, 'model'>

export const pullable = (kind: OutputKind): kind is Pullable => kind !== 'model'

export function pullOut(sourceId: string, kind: Pullable, label: string, files: string[]): string {
  const source = nodeById(sourceId)!
  const { addNode, link } = useReel.getState()
  const name = `${source.data.name} · ${label}`
  const at = rightOf(source)
  const id = kind === 'text' ? addNode('text', at, { name, text: files[0] ?? '' }) : addNode(kind === 'images' ? 'image' : kind, at, { name, outputs: files })
  link(source.id, id)
  return id
}
