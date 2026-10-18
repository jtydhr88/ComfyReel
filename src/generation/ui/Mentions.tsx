import { useState } from 'react'

import { t } from '../../platform/i18n'
import { currentOutput, upstream, useReel, type ReelNode } from '../../canvas/store'
import { KIND_ICONS } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { refBlock, type RefKind } from '../refs'
import '../../styles/canvas.css'

const KINDS = ['image', 'video', 'audio', 'text'] as const
const LINKED_SHOWN = 12

type Kind = typeof KINDS[number]

export interface Candidate { node: ReelNode; kind: Kind; linked: boolean; block: 'limit' | 'unsupported' | null }

export function mentionCandidates(target: ReelNode, nodes: ReelNode[], query: string): Candidate[] {
  const ups = new Set(upstream(target.id).map((n) => n.id))
  const q = query.trim().toLowerCase()
  const all = nodes
    .filter((n) => n.id !== target.id && (KINDS as readonly string[]).includes(n.type!) && n.data.name.toLowerCase().includes(q))
    .map((n): Candidate => {
      const kind = n.type as Kind
      const linked = ups.has(n.id)
      return { node: n, kind, linked, block: linked || kind === 'text' ? null : refBlock(target, kind as RefKind) }
    })
  return [...all.filter((c) => c.linked), ...KINDS.flatMap((k) => all.filter((c) => !c.linked && c.kind === k))]
}

export const selectable = (list: Candidate[]) => list.filter((c) => !c.block)

function Row({ c, active, onPick }: { c: Candidate; active: boolean; onPick: (n: ReelNode) => void }) {
  const Icon = KIND_ICONS[c.kind]
  const src = currentOutput(c.node)
  return (
    <button
      className={`cr-mention-row${active ? ' is-active' : ''}`}
      disabled={!!c.block}
      title={c.block ? t(`parity.mention.${c.block}`) : c.node.data.name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(c.node)}
    >
      {c.kind === 'image' && src ? <img className="cr-chip-img" src={src} /> : <Icon size={14} />}
      <span>{c.node.data.name}</span>
    </button>
  )
}

export function MentionMenu({ anchor, list, active, onPick, onClose }: { anchor: HTMLElement | null; list: Candidate[]; active: number; onPick: (n: ReelNode) => void; onClose: () => void }) {
  useReel((s) => s.edges)
  const [more, setMore] = useState(false)
  const linked = list.filter((c) => c.linked)
  const shownLinked = more ? linked : linked.slice(0, LINKED_SHOWN)
  const activeId = selectable(list)[active]?.node.id
  const row = (c: Candidate) => <Row key={c.node.id} c={c} active={c.node.id === activeId} onPick={onPick} />
  return (
    <Popover anchor={anchor} open onClose={onClose} className="cr-zoom-menu cr-mention">
      {list.length === 0 && <div className="cr-mention-empty">{t('parity.mention.empty')}</div>}
      {linked.length > 0 && <h5>{t('parity.mention.linked')}</h5>}
      {shownLinked.map(row)}
      {shownLinked.length < linked.length && <button className="cr-mention-row" onMouseDown={(e) => e.preventDefault()} onClick={() => setMore(true)}>{t('parity.mention.more')}</button>}
      {KINDS.map((k) => {
        const items = list.filter((c) => !c.linked && c.kind === k)
        return items.length > 0 && <div key={k}><h5>{t(`parity.mention.kind.${k}`)}</h5>{items.map(row)}</div>
      })}
    </Popover>
  )
}
