import type { XYPosition } from '@xyflow/react'

import { TEXT_LIMIT } from '../nodes/textDocs'
import { t } from '../platform/i18n'
import { kindOfFile, uploadAll, type Picked } from '../ui/files'
import { attempt, toast } from '../ui/Toast'
import { CLIP_MARK, pasteAt } from './commands'
import { BASE } from './layout'
import { freeNear, gridSpots } from './placement'
import { useReel } from './store'

export function placeFiles(list: Picked[], at: XYPosition) {
  const spots = gridSpots(at, list.length)
  list.forEach(({ url, kind, name }, i) => useReel.getState().addNode(kind, freeNear(spots[i], ...spots.cell), { outputs: [url], name }))
}

export function pasteText(text: string, centre: XYPosition) {
  useReel.getState().addNode('text', freeNear({ x: centre.x - BASE / 2, y: centre.y - BASE / 2 }, BASE, BASE), { text: text.slice(0, TEXT_LIMIT) })
}

export const pastesAsText = (text: string) => !!text.trim() && text !== CLIP_MARK

export async function pasteSystem(at: XYPosition, centre: XYPosition) {
  const items = await navigator.clipboard?.read?.().catch(() => null)
  const files: File[] = []
  let text = ''
  for (const item of items ?? []) {
    for (const type of item.types) {
      if (kindOfFile(type)) files.push(new File([await item.getType(type)], `pasted.${type.split('/')[1]}`, { type }))
      else if (type === 'text/plain') text = await (await item.getType(type)).text()
    }
  }
  if (files.length) return attempt(uploadAll(files).then((list) => placeFiles(list, centre)))
  if (pastesAsText(text)) return pasteText(text, centre)
  if (!pasteAt(at)) toast(t(items ? 'paste.empty' : 'paste.useShortcut'))
}
