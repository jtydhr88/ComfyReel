import type { ReactNode } from 'react'

import { duplicate, groupSelection } from '../commands'
import { ARRANGES, arrangeSelection, type Arrange } from '../groupLayout'
import { t } from '../../platform/i18n'
import type { ReelNode } from '../store'
import { Drop } from './BoardTools'
import { IconArrange, IconLayoutColumn, IconLayoutGrid, IconLayoutRow } from './groupIcons'
import { IconChevron, IconCopy, KIND_ICONS } from '../../ui/icons'

const ARRANGE_ICONS: Record<Arrange, ReactNode> = { grid: <IconLayoutGrid />, horizontal: <IconLayoutRow />, vertical: <IconLayoutColumn /> }

export function SelectionTools({ nodes }: { nodes: ReelNode[] }) {
  const loose = nodes.filter((n) => n.type !== 'group')
  return (
    <>
      <Drop title={t('groups.layout')} label={<><IconArrange /><IconChevron /></>}>
        {(close) => ARRANGES.map((m) => <button key={m} className="cr-menu-item" onClick={() => { close(); arrangeSelection(m) }}>{ARRANGE_ICONS[m]}{t(`groups.layout.${m}`)}</button>)}
      </Drop>
      <span className="cr-nt-sep" />
      <button className="cr-nt-btn" title={t('selection.copyHint')} onClick={() => duplicate()}><IconCopy />{t('selection.copy')}</button>
      {loose.length > 1 && <button className="cr-nt-btn" onClick={groupSelection}><KIND_ICONS.group size={16} />{t('context.group')}</button>}
    </>
  )
}
