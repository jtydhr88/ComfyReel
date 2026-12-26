import { carryOver, filmChanges, filmPrompt, filmValues, type CarriedOver, type FilmValue } from '../actionkit/film'
import { isMediaKind } from '../actionkit/io'
import type { ActionValues } from '../actionkit/types'
import { viewportCenter } from '../agent/command'
import { placeNode } from '../canvas/placement'
import { isMotion, newNodeId, useReel, type MotionNode, type ReelNode } from '../canvas/store'
import { inputKey } from '../generation/generate'
import { cancel } from '../generation/jobs'
import { remember } from '../generation/results'
import { viewUrl } from '../platform/comfy/api'
import { byLabel, fileOf, filmOf, motionData, motionNode, ownValues, shownFilm, type MotionFilm, type ReelPayload } from './film'

const read = new Map<string, ActionValues>()

const ownNode = (film: string) => useReel.getState().nodes.filter(isMotion).find((n) => n.data.film?.film === film && n.data.film.home === n.id)

export function readFilm({ film }: { film: string }): { values: FilmValue[] | null } {
  const node = ownNode(film)
  if (!node) return { values: null }
  read.set(node.id, ownValues(node))
  return { values: filmValues(shownFilm(node)!) }
}

function unread(node: MotionNode): ActionValues {
  const known = read.get(node.id) ?? {}
  return Object.fromEntries(Object.entries(ownValues(node)).filter(([key, value]) => value !== known[key]))
}

function sourcesOf(film: MotionFilm, nodes: ReelNode[], before?: MotionNode): Record<string, string> {
  const old = before?.data.film?.io.inputs ?? []
  return Object.fromEntries(film.io.inputs.filter((it) => isMediaKind(it.kind)).flatMap((it) => {
    const from = nodes.find((n) => n.id !== before?.id && fileOf(n) === it.default)?.id
      ?? (old.some((o) => o.key === it.key && o.default === it.default) ? before?.data.sources?.[it.key] : undefined)
    return from ? [[it.key, from]] : []
  }))
}

const stillTaken = (node: MotionNode, film: MotionFilm, values: ActionValues, kept: string[]) =>
  Object.fromEntries(Object.entries(node.data.taken ?? {})
    .filter(([key]) => kept.includes(key) || film.io.inputs.some((it) => it.key === key && it.default === values[key])))

const rendered = (node: MotionNode) => (node.data.genKey === inputKey(node) ? JSON.stringify(filmPrompt(shownFilm(node)!)) : '')

const told = ({ kept, gone }: CarriedOver) => ({
  ...(kept.length ? { kept_from_the_node: byLabel(kept), kept_because: 'the user set these on the node and they stay as the user has them: tell the user' } : {}),
  ...(gone.length ? { gone_from_the_node: byLabel(gone), gone_because: 'the user set these on the node and this version of the film has no such value: tell the user' } : {}),
})

export function placeFilm({ film: payload, chat }: { film: ReelPayload; chat?: string }) {
  const { nodes, addNode, link, patch } = useReel.getState()
  const motions = nodes.filter(isMotion)
  const own = ownNode(payload.film)
  const asked = own || !chat ? undefined : motions.find((n) => n.data.asking === chat && !n.data.film)
  const before = own ?? asked
  const id = before?.id ?? newNodeId('video')
  const next = filmOf(payload, id)
  const shows = own && rendered(own)
  const carried: CarriedOver = own ? carryOver({ ...own.data.film!, values: unread(own) }, next) : { film: next, kept: [], gone: [] }
  const film = { ...next, values: carried.film.values }
  const sources = sourcesOf(film, nodes, before)
  const linked = [...new Set(Object.values(sources))]
  if (before?.data.job) void cancel(id)
  if (!before) addNode('video', viewportCenter(), motionData(), id)
  for (const from of linked) link(from, id)
  patch(id, {
    film, sources, asking: undefined, error: '', errorDetail: undefined, aspect: payload.width / payload.height,
    taken: own && stillTaken(own, next, ownValues(own), carried.kept.map((c) => c.key)),
    ...(own ? {} : { name: payload.title }),
  })
  const near = nodes.find((n) => n.id === linked[0])
  if (!before) placeNode(id, near ? { near } : { at: viewportCenter() })
  else if (!own && !before.parentId) placeNode(id, { at: before.position })
  const placed = motionNode(id)!
  if (shows && shows === JSON.stringify(filmPrompt(shownFilm(placed)!))) patch(id, { genKey: inputKey(placed) })
  const node = motionNode(id)!
  const done = payload.video && !filmChanges(film).length ? viewUrl(payload.video) : null
  if (done) {
    patch(id, { outputs: [done, ...node.data.outputs.filter((o) => o !== done)], current: 0, genKey: inputKey(node) })
    remember(node, [done])
  }
  const current = !!done || node.data.genKey === inputKey(node)
  return {
    film: payload.film, node: id, name: node.data.name,
    placed: own ? "the film's Motion node has this version" : asked ? 'the Motion node the user asked from has the film' : 'a new Motion node',
    ...(linked.length ? { linked_from: linked } : {}),
    ...told(carried),
    ...(payload.transparent ? { transparent: 'linked into a smart edit, it lies on a motion track above the clips' } : {}),
    next: current ? 'the node shows the finished render'
      : `call run_nodes with ids ["${id}"], then wait_nodes: the node renders this version with what the user has on it`,
  }
}
