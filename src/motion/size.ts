import type { Film } from '../actionkit/film'
import { isMediaKind } from '../actionkit/io'

const PICTURE_MIN = 160
const AROUND = 107
const GAP = 8
const FIELD = 35
const LONG_FIELD = 64
const FILE = 21
const HELD = 28
const PART = 45

export function filmHeight(film: Film, width: number, aspect: number, held: number): number {
  const { inputs } = film.io
  const fields = inputs.filter((it) => !isMediaKind(it.kind)).map((it) => GAP + (it.props?.multiline ? LONG_FIELD : FIELD))
  const files = inputs.length - fields.length
  const parts = new Set(inputs.flatMap((it) => it.part ?? [])).size
  return Math.ceil(Math.max(PICTURE_MIN, width / aspect) + AROUND + fields.reduce((sum, h) => sum + h, 0) + parts * PART + (files && GAP + files * FILE) + (held && GAP + held * HELD))
}
