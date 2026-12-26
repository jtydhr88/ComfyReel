import { filmPrompt } from '../actionkit/film'
import { isMediaKind } from '../actionkit/io'
import type { ParamType } from '../actionkit/types'
import { sendMessage, useBot } from '../agent/bot'
import { upstream, useReel, type MotionNode } from '../canvas/store'
import { inputKey } from '../generation/generate'
import { call, send } from '../platform/comfy/api'
import { fill } from '../platform/prompt'
import { fileOf, heldFile, motionNode, setByUser, shownFilm } from './film'
import askBlank from './prompts/blank.md?raw'
import askChange from './prompts/change.md?raw'

const TYPES: Partial<Record<ParamType, string>> = { INT: 'int', FLOAT: 'number', BOOLEAN: 'bool', COLOR: 'color' }

async function handOver(id: string) {
  const node = motionNode(id)!
  const film = shownFilm(node)!
  const mine = film.home === id
  const plain = film.io.inputs.filter((it) => !isMediaKind(it.kind) && !it.input.includes('#/'))
  const known = await call<{ film: string }>('/code2video/films', send('POST', {
    ...(mine ? { film: film.film } : {}), title: film.title, poster: film.poster, workflow: filmPrompt(film),
    fields: plain.map((it) => ({ node: it.node, input: it.input, label: it.label, type: (it.ptype && TYPES[it.ptype]) ?? 'string' })),
  }))
  if (!known || (mine && known.film === film.film)) return
  const { patch } = useReel.getState()
  const fresh = node.data.genKey === inputKey(node)
  const inputs = film.io.inputs.map((it) => ({ ...it, default: film.values[it.key] ?? it.default }))
  patch(id, { film: { ...film, film: known.film, home: id, workflow: filmPrompt(film), io: { ...film.io, inputs }, values: {} } })
  if (fresh) patch(id, { genKey: inputKey(motionNode(id)!) })
}

function requestContext(node: MotionNode): string {
  const film = shownFilm(node)
  const files = (node.data.files ?? []).map((f) => `the user's ${f.kind === 'model' ? '3D model' : 'Lottie animation'}, file "${heldFile(f)}"`)
  const links = [...upstream(node.id).map((n) => `${n.id} "${n.data.name}" (${n.type}${fileOf(n) && `, file "${fileOf(n)}"`})`), ...files].join('; ') || 'nothing'
  const at = { node: node.id, name: node.data.name, links }
  return film ? fill(askChange, { ...at, film: film.film, values: JSON.stringify(setByUser(node)) }) : fill(askBlank, at)
}

export async function askAgent(id: string, text: string) {
  if (motionNode(id)!.data.film) await handOver(id)
  useBot.setState({ open: true })
  const message = await sendMessage(text, [], requestContext(motionNode(id)!))
  useReel.getState().patch(id, { asking: message.chat_id })
}
