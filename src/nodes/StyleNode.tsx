import type { NodeProps } from '@xyflow/react'
import { useState } from 'react'

import { t } from '../platform/i18n'
import { STYLE_SIZE } from '../canvas/layout'
import { materialName, materialOf } from '../generation/materials'
import type { NodeOf } from '../canvas/store'
import { swapStyle } from '../generation/styleNode'
import { hue, MaterialLibrary } from '../generation/ui/MaterialLibrary'
import { IconBrush, IconRefresh } from '../ui/icons'
import { NodeShell } from './NodeShell'
import '../styles/script.css'

export function StyleNode(props: NodeProps<NodeOf<'style'>>) {
  const node = props as unknown as NodeOf<'style'>
  const [open, setOpen] = useState(false)
  const m = materialOf(node.data.settings.style)
  const h = m ? hue(m.id) : 0
  return (
    <NodeShell node={node} width={STYLE_SIZE} height={STYLE_SIZE} source>
      {m ? (
        <div
          className="cr-p2-style"
          style={{
            background: `radial-gradient(circle at 30% 25%, hsl(${(h + 40) % 360} 70% 62%), transparent 55%), ` +
              `linear-gradient(160deg, hsl(${h} 55% 38%), hsl(${(h + 200) % 360} 45% 14%))`,
          }}
        >
          {m.lora && <span className="cr-stylelib-badge">LoRA</span>}
          <b>{materialName(m)}</b>
          <button className="cr-p2-style-swap nodrag" title={t('p2.swapStyle')} onClick={() => setOpen(true)}><IconRefresh size={14} /></button>
        </div>
      ) : (
        <button className="cr-p2-style is-empty nodrag" onClick={() => setOpen(true)}><IconBrush size={28} /><span>{t('p2.selectStyle')}</span></button>
      )}
      {open && <MaterialLibrary kind="style" current={m?.id} onPick={(id) => { swapStyle(node.id, materialOf(id)!); setOpen(false) }} onClose={() => setOpen(false)} />}
    </NodeShell>
  )
}
