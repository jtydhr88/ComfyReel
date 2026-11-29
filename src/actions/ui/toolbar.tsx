import { acceptsKind, surfaceOf } from '../../actionkit/surface'
import type { ActionDef } from '../../actionkit/types'
import type { ReelNode } from '../../canvas/store'
import type { Item } from '../../tools/ui/Bar'
import type { BarKind, Entry } from '../../tools/ui/tools'
import { IconAction } from '../../ui/icons'
import { applyAction } from '../apply'

export const ACTION_SLOT = 'actions'

export function actionItems(bar: BarKind, node: ReelNode, list: ActionDef[]): [Entry, Item][] {
  return list.filter((def) => surfaceOf(def) === 'tool' && acceptsKind(def, bar)).map((def, order) => [
    { bar, slot: ACTION_SLOT, order, item: () => null },
    { icon: <IconAction size={16} />, label: def.name, title: def.description, act: () => { applyAction(node, def) } },
  ])
}
