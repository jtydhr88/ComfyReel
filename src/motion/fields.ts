import type { Film } from '../actionkit/film'
import { isMediaKind } from '../actionkit/io'
import type { ActionInput } from '../actionkit/types'
import { coerce } from '../actionkit/values'
import { isMotion, nodeById, useReel, type MotionNode, type NodePatch } from '../canvas/store'
import { inputKey } from '../generation/generate'
import { fill } from '../platform/prompt'
import { fieldName, heldFile, ownValues, setByUser } from './film'
import { partsIn, type Part, type Taken } from './names'
import setPrompt from './prompts/set.md?raw'

const plain = (film: Film) => film.io.inputs.filter((it) => !isMediaKind(it.kind))

const filmName = ({ id, data: { film } }: MotionNode) =>
  (film!.home === id ? film!.film : `a film of its own${film!.film ? `, copied from ${film!.film}` : ''}`)

function fieldOf(film: Film, name: string): ActionInput {
  const key = name.trim().toLowerCase()
  const list = plain(film)
  const found = list.find((it) => it.key.toLowerCase() === key || fieldName(film, it).toLowerCase() === key)
  if (!found) throw new Error(`no field ${JSON.stringify(name)} on this node; its fields: ${list.map((it) => fieldName(film, it)).join(', ')}`)
  return found
}

function valueOf(it: ActionInput, raw: unknown): unknown {
  const { min = -Infinity, max = Infinity, values } = it.props ?? {}
  const value = coerce(it, raw)
  const outside = typeof value === 'number' && (value < min || value > max)
  if (value === undefined || outside || (values && !values.includes(value as string))) {
    const takes = values ? `one of ${values.join(', ')}` : outside ? `${min} to ${max}` : it.ptype
    throw new Error(`${it.label} takes ${takes}; got ${JSON.stringify(raw)}`)
  }
  return value
}

function partOf(it: ActionInput, raw: Partial<Taken>): Part {
  if (it.kind !== 'text') throw new Error(`${it.label} is not a text field: only a text field can follow a script`)
  const source = nodeById(String(raw.node))
  const parts = source ? partsIn(source) : []
  if (!parts.length) throw new Error(`${JSON.stringify(raw.node)} is not a script or text node with words in it`)
  const found = parts.find((p) => p.part === raw.part || `name:${p.label}` === raw.part)
  if (!found) throw new Error(`"${source!.data.name}" has no part ${JSON.stringify(raw.part)}; its parts: ${parts.map((p) => (p.part.startsWith('name:') ? `name:${p.label}` : p.part)).join(', ')}`)
  return found
}

export function filmState(node: MotionNode) {
  const { film, genKey, taken } = node.data
  const files = node.data.files?.length ? node.data.files.map(heldFile) : undefined
  if (!film) return { film: null, files }
  const values = ownValues(node)
  const set = Object.keys(setByUser(node))
  const follows = plain(film).flatMap((it) => (taken?.[it.key] ? [[fieldName(film, it), taken[it.key]]] : []))
  return {
    film: filmName(node),
    files,
    fields: Object.fromEntries(plain(film).map((it) => [fieldName(film, it), values[it.key] ?? it.default])),
    set_on_node: set.length ? set : undefined,
    follows: follows.length ? Object.fromEntries(follows) : undefined,
    needs_render: genKey === inputKey(node) ? undefined : true,
    transparent: film.transparent || undefined,
  }
}

export function fieldsPatch(node: MotionNode, params: Record<string, unknown> = {}, follow: Record<string, Partial<Taken> | null> = {}): NodePatch {
  const { film, taken } = node.data
  if (!film) throw new Error(`"${node.data.name}" is an empty Motion node: it has fields once a film is in it`)
  const values = { ...film.values }
  const now = ownValues(node)
  const follows = { ...taken }
  for (const [name, raw] of Object.entries(params)) {
    const it = fieldOf(film, name)
    delete follows[it.key]
    if (raw === null) delete values[it.key]
    else values[it.key] = valueOf(it, raw)
  }
  for (const [name, raw] of Object.entries(follow)) {
    const it = fieldOf(film, name)
    if (raw === null) {
      values[it.key] = now[it.key]
      delete follows[it.key]
      continue
    }
    const { node: source, part, text } = partOf(it, raw)
    values[it.key] = text
    follows[it.key] = { node: source, part }
  }
  return { film: { ...film, values }, taken: follows }
}

export function setOnNodes(): string {
  const list = useReel.getState().nodes.filter(isMotion).flatMap((n) => {
    const set = setByUser(n)
    return Object.keys(set).length ? [`"${n.data.name}" (${n.id}, film ${filmName(n)}): ${JSON.stringify(set)}`] : []
  })
  return list.length ? fill(setPrompt, { list: list.join('; ') }) : ''
}
