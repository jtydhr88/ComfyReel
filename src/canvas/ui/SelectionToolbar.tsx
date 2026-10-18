import { NodeToolbar, Position } from '@xyflow/react'

import { optimizable } from '../../generation/batchOptimize'
import type { ReelNode } from '../store'
import { BatchOptimizeButton } from '../../generation/ui/BatchOptimize'
import { SelectionTools } from './SelectionTools'
import { SkillCreateButton } from '../../skills/ui/SkillSelectionBar'

export function SelectionToolbar({ nodes }: { nodes: ReelNode[] }) {
  const items = nodes.filter((n) => n.type !== 'group')
  return (
    <NodeToolbar nodeId={nodes.map((n) => n.id)} position={Position.Top} offset={16} isVisible className="cr-nt nodrag nowheel">
      <SelectionTools nodes={nodes} />
      {items.filter(optimizable).length > 1 && <BatchOptimizeButton nodes={items} />}
      {items.length > 1 && <SkillCreateButton nodes={items} />}
    </NodeToolbar>
  )
}