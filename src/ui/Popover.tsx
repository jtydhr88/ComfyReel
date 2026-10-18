import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const GAP = 8
const MARGIN = 12

interface Props {
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  placement?: 'top' | 'bottom'
  align?: 'start' | 'center'
  className?: string
  children: ReactNode
}

export function Popover({ anchor, open, onClose, placement = 'top', align = 'start', className = '', children }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchor || !ref.current) return setPos(null)
    const a = anchor.getBoundingClientRect()
    const p = ref.current.getBoundingClientRect()
    let left = align === 'center' ? a.left + a.width / 2 - p.width / 2 : a.left
    left = Math.min(Math.max(MARGIN, left), innerWidth - p.width - MARGIN)
    const above = a.top - GAP - p.height
    const below = a.bottom + GAP
    const fitsAbove = above >= MARGIN
    const fitsBelow = below + p.height <= innerHeight - MARGIN
    const roomier = a.top > innerHeight - a.bottom ? above : below
    const top = placement === 'top' ? (fitsAbove ? above : fitsBelow ? below : roomier) : (fitsBelow ? below : fitsAbove ? above : roomier)
    setPos({ left, top: Math.max(MARGIN, Math.min(top, innerHeight - p.height - MARGIN)) })
  }, [open, anchor, placement, align])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const target = e.target as Node
      if (!ref.current?.contains(target) && !anchor?.contains(target)) onClose()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('keydown', key)
    }
  }, [open, anchor, onClose])

  if (!open) return null
  return createPortal(
    <div ref={ref} className={`cr-popover ${className}`} style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }} onWheel={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  )
}
