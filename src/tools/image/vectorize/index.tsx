import { vectorizeMissing } from '../../../generation/models'
import { t } from '../../../platform/i18n'
import { IconVectorize } from '../../ui/icons'
import { block } from '../../ui/items'
import type { ToolDef } from '../../ui/tools'
import op from './op'
import { label } from '../../../canvas/derive'

export default {
  op,
  entries: [{
    bar: 'image', slot: 'edit', order: 10,
    item: (c) => {
      const reason = c.running.includes('vectorize') ? t('parity.vectorizeBusy') : vectorizeMissing()
      return {
        icon: <IconVectorize />, label: t('tools.vectorize'), ...block(reason), title: reason ?? t('tools.vectorizeTip'),
        act: () => c.derive({ type: 'vectorize' }, label('tools.vectorize'), true),
      }
    },
  }],
} satisfies ToolDef
