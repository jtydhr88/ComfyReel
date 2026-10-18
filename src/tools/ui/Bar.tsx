import { NodeToolbar, Position, useStore } from '@xyflow/react'
import { Fragment, useRef, useState, type ReactNode } from 'react'

import { IconChevron } from '../../ui/icons'
import '../../styles/canvas.css'

export interface Item { icon?: ReactNode; label: string; act: () => void; disabled?: boolean; title?: string; sep?: boolean; sub?: (close: () => void) => ReactNode }

function SubItem({ item, close }: { item: Item; close: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="cr-tb-sub" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button role="menuitem" className={open ? 'is-open' : ''}>{item.icon}{item.label}<IconChevron /></button>
      {open && <div className="cr-tb-subpanel">{item.sub!(close)}</div>}
    </div>
  )
}

export function Shell({ id, scaled = false, bottom = false, plain = false, children }: { id: string; scaled?: boolean; bottom?: boolean; plain?: boolean; children: ReactNode }) {
  const zoom = useStore((s) => s.transform[2])
  const k = scaled ? zoom : 1
  return (
    <NodeToolbar nodeId={id} position={bottom ? Position.Bottom : Position.Top} offset={(bottom ? 16 : scaled ? 32 : 40) * k} isVisible className="cr-tb-host nodrag nowheel">
      {plain ? children : <div className={`cr-tb${scaled ? ' is-compact' : ''}`} style={{ zoom: k }}>{children}</div>}
    </NodeToolbar>
  )
}

const New = () => <span className="cr-tb-new">NEW</span>

export function Btn({ icon, label, badge, title, disabled, onClick }: { icon?: ReactNode; label: string; badge?: boolean; title?: string; disabled?: boolean; onClick: () => void }) {
  return <button className="cr-tb-btn" title={title} disabled={disabled} onClick={onClick}>{icon}<span>{label}</span>{badge && <New />}</button>
}

export function IconBtn({ icon, title, active, disabled, onClick }: { icon: ReactNode; title: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return <button className={`cr-tb-icon${active ? ' is-active' : ''}`} title={title} aria-label={title} disabled={disabled} onClick={onClick}>{icon}</button>
}

export const Sep = ({ tall }: { tall?: boolean }) => <span className={`cr-tb-sep${tall ? ' is-tall' : ''}`} />

export function Menu({ items, close }: { items: Item[]; close: () => void }) {
  return (
    <div className="cr-tb-menu" role="menu">
      {items.map((i) => (
        <Fragment key={i.label}>
          {i.sep && <hr className="cr-tb-menu-sep" />}
          {i.sub ? <SubItem item={i} close={close} /> : <button role="menuitem" disabled={i.disabled} title={i.title} onClick={() => { close(); i.act() }}>{i.icon}{i.label}</button>}
        </Fragment>
      ))}
    </div>
  )
}

export function Split({ icon, label, badge, title, items, onPrimary }: { icon: ReactNode; label?: string; badge?: boolean; title?: string; items: Item[]; onPrimary?: () => void }) {
  const [open, setOpen] = useState(false)
  const timer = useRef(0)
  const enter = () => { clearTimeout(timer.current); setOpen(true) }
  const leave = () => { timer.current = window.setTimeout(() => setOpen(false), 150) }
  const primary = onPrimary ?? items[0].act
  return (
    <div className="cr-tb-split" onPointerEnter={enter} onPointerLeave={leave}>
      <button
        className={`cr-tb-btn${open ? ' is-open' : ''}`}
        title={title ?? items[0].title}
        aria-label={title}
        aria-haspopup="menu"
        onClick={() => { setOpen(false); if (onPrimary || !items[0].disabled) primary() }}
      >
        {icon}{label && <span>{label}</span>}{badge && <New />}<IconChevron />
      </button>
      {open && <Menu items={items} close={() => setOpen(false)} />}
    </div>
  )
}
