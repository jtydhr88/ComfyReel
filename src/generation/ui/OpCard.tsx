import { t } from '../../platform/i18n'
import type { ReelNode } from '../../canvas/store'
import { CARDS } from '../../tools/ui/tools'
import '../../styles/generation.css'

export function OpCard({ node }: { node: ReelNode }) {
  const Card = node.data.op && CARDS[node.data.op.type]
  return <div className="cr-opcard">{Card ? <Card node={node} /> : <p>{t('opc.ready', node.data.name)}</p>}</div>
}
