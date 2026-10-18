import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../../platform/i18n'

type To = 'up' | 'down' | 'top' | 'bottom'

interface Props {
  at: { x: number; y: number }
  locked: boolean
  single: boolean
  canPaste: boolean
  onClose: () => void
  onCopy: () => void
  onDuplicate: () => void
  onPaste: () => void
  onDelete: () => void
  onOrder: (to: To) => void
}

const mod = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'

export function LayerMenu({ at, locked, single, canPaste, onClose, onCopy, onDuplicate, onPaste, onDelete, onOrder }: Props) {
  useEffect(() => {
    const away = () => onClose()
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [onClose])
  const items: [string, string, boolean, () => void][] = [
    [t('context.copyImage'), `${mod}C`, false, onCopy],
    [t('menu.createCopy'), `${mod}D`, locked, onDuplicate],
    [t('context.paste'), `${mod}V`, !canPaste, onPaste],
    [t('me.delete'), '⌫', locked || single, onDelete],
    [t('layers.up'), ']', locked, () => onOrder('up')],
    [t('layers.down'), '[', locked, () => onOrder('down')],
    [t('layers.top'), '⇧]', locked, () => onOrder('top')],
    [t('layers.bottom'), '⇧[', locked, () => onOrder('bottom')],
  ]
  return createPortal(
    <div className="cr-menu cr-layers-menu" style={{ left: at.x, top: at.y }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {items.map(([label, keys, off, act], i) => (
        <button key={label} className={`cr-menu-item${i === 3 || i === 4 ? ' has-sep' : ''}`} disabled={off} onClick={() => { onClose(); act() }}>
          <span>{label}</span><small>{keys}</small>
        </button>
      ))}
    </div>,
    document.body,
  )
}
