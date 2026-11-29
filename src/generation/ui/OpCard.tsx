import { t } from '../../platform/i18n'
import type { ReelNode } from '../../canvas/store'
import { CARDS } from '../../tools/ui/tools'
import { hasForm } from '../../actions/ops'
import { ActionCard } from '../../actions/ui/ActionCard'
import '../../styles/generation.css'
import { shownName } from '../../canvas/derive'

export function OpCard({ node }: { node: ReelNode }) {
  const Card = node.data.op && (hasForm(node.data.op) ? ActionCard : CARDS[node.data.op.type])
  return <div className="cr-opcard">{Card ? <Card node={node} /> : <p>{t('opc.ready', shownName(node.data))}</p>}</div>
}
