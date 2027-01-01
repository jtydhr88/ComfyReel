import { useLayoutEffect, useRef, type ReactNode } from 'react'

const MARGIN = 12
const GAP = 8

export type FlyoutAt = { left: number; flip: number; top: number }

export function flyoutAt(el: HTMLElement): FlyoutAt {
  const r = el.getBoundingClientRect()
  return { left: r.right + GAP, flip: r.left - GAP, top: r.top - 6 }
}

export function Flyout({ at, className = '', children }: { at: FlyoutAt; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current!
    const box = el.getBoundingClientRect()
    if (box.right > innerWidth - MARGIN) el.style.left = `${Math.max(MARGIN, at.flip - box.width)}px`
    const over = box.bottom - (innerHeight - MARGIN)
    if (over > 0) el.style.top = `${Math.max(MARGIN, at.top - over)}px`
  }, [at])

  return (
    <div ref={ref} className={`cr-popover cr-add-sub ${className}`} style={{ left: at.left, top: at.top, maxHeight: innerHeight - 2 * MARGIN, overflowY: 'auto' }} role="menu">
      {children}
    </div>
  )
}
