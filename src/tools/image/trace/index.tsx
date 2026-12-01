import { traceMissing } from '../../../generation/models'
import { t } from '../../../platform/i18n'
import { IconVectorize } from '../../ui/icons'
import { block } from '../../ui/items'
import type { ToolDef } from '../../ui/tools'
import op from './op'
import { label } from '../../../canvas/derive'

export default {
  op,
  entries: [{
    bar: 'image', slot: 'edit', order: 9,
    item: (c) => {
      const reason = c.running.includes('trace') ? t('parity.traceBusy') : traceMissing()
      return {
        icon: <IconVectorize />, label: t('tools.trace'), ...block(reason), title: reason ?? t('tools.traceTip'),
        act: () => c.derive({ type: 'trace' }, label('tools.trace'), true),
      }
    },
  }],
} satisfies ToolDef
