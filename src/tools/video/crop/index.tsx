import { t } from '../../../platform/i18n'
import type { ToolDef } from '../../ui/tools'
import { CropEditor } from '../../image/ui/CropEditor'
import { grabFrame, liveTime } from '../frames'
import op from './op'

export default {
  op,
  entries: [{
    bar: 'video', slot: 'breakdown', order: 2,
    item: (c) => {
      const [w, h] = c.meta
      const apply = (box: { x: number; y: number; w: number; h: number }) => {
        c.show(null)
        c.derive({ type: 'cropVideo', x: Math.round(box.x * w), y: Math.round(box.y * h), w: Math.round(box.w * w), h: Math.round(box.h * h) }, t('tools.crop'))
      }
      return {
        label: t('tb.video.crop'), disabled: !w,
        act: () => void grabFrame(c.src, 'current', liveTime(c.node.id)).then((f) => c.show(<CropEditor src={f.url} focusable={false} onClose={() => c.show(null)} onApply={apply} />)),
      }
    },
  }],
} satisfies ToolDef
