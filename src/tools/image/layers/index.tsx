import { t } from '../../../platform/i18n'
import { IconLayers } from '../../../ui/icons'
import { part } from '../../ui/part'
import type { ToolDef } from '../../ui/tools'
import op from './op'

export default {
  op,
  entries: [{
    bar: 'image', slot: 'more', order: 1,
    item: (c) => (c.node.data.op?.type === 'layers' && c.node.data.outputs.length > 1
      ? { icon: <IconLayers size={16} />, label: t('layers.edit'), act: () => c.open('layerEdit') }
      : { icon: <IconLayers size={16} />, label: t('tools.layers'), act: () => c.open('layers') }),
  }],
  modes: {
    layers: {
      top: null,
      panel: part(() => import('../ui/LayerSelect').then((m) => m.LayerSelectPanel)),
      layer: part(() => import('../ui/LayerSelect').then((m) => m.LayerSelectLayer)),
    },
    layerEdit: {
      top: null,
      panel: part(() => import('../ui/LayerEditor').then((m) => m.LayerBar)),
      layer: part(() => import('../ui/LayerEditor').then((m) => m.LayerStage)),
    },
  },
} satisfies ToolDef
