import { isKind, upstream, type NodeOf, type ReelNode } from '../canvas/store'
import { plainText } from '../generation/plainText'
import { t } from '../platform/i18n'
import { castNames } from '../script/screenplay'

export interface Taken { node: string; part: string }

export interface Part extends Taken { label: string; text: string }

type Piece = Omit<Part, 'node'>

const castParts = (cast: { id: string; name: string }[]): Piece[] => (cast.length ? [
  { part: 'cast', label: t('motion.part.cast'), text: cast.map((c) => c.name).join('\n') },
  ...cast.map(({ id, name }) => ({ part: `name:${id}`, label: name, text: name })),
] : [])

function scriptParts({ data: { script, text } }: NodeOf<'script'>): Piece[] {
  if (!script) return castParts(castNames(text).map((name) => ({ id: name, name })))
  const { title } = script
  const lines = script.shots.map((s) => s.dialogue.trim()).filter(Boolean)
  return [
    ...(title ? [{ part: 'title', label: t('motion.part.title', title), text: title }] : []),
    ...castParts(script.characters.filter((c) => c.name)),
    ...(lines.length ? [{ part: 'lines', label: t('motion.part.lines'), text: lines.join('\n') }] : []),
  ]
}

export function partsIn(node: ReelNode): Part[] {
  const pieces = isKind(node, 'script') ? scriptParts(node)
    : isKind(node, 'text') ? [{ part: 'text', label: node.data.name, text: plainText(node.data.text) }] : []
  return pieces.filter((p) => p.text).map((p) => ({ ...p, node: node.id }))
}

export const partsOf = (id: string): Part[] => upstream(id).flatMap(partsIn)

export const takenText = (id: string, from: Taken) => partsOf(id).find((p) => p.node === from.node && p.part === from.part)?.text
