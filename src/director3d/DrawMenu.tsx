import { useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../platform/i18n'
import { IconCircle } from '../ui/icons'
import { trailKeys } from './keyTrail'
import type { Composition } from './model'
import { attachPath } from './pathBind'
import { pickPathOf } from './picked'
import { useDirector } from './store'
import { IconLine, IconPath, IconPen, IconPencil, IconRect } from './timelineIcons'
import { useTimeline, type DrawTool } from './timelineState'
import { keyable, trackFor } from './trackEdit'

const TOOLS: [DrawTool, () => React.ReactNode][] = [
  ['ring', () => <IconCircle size={16} />],
  ['line', () => <IconLine />],
  ['rectangle', () => <IconRect />],
  ['pencil', () => <IconPencil />],
  ['pen', () => <IconPen />],
]

export function DrawMenu({ targetId, composition, commit }: { targetId: string; composition: Composition; commit: (next: Composition) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const following = !!composition.cameras.find((e) => e.id === targetId)?.followTargetId
  const ref = trackFor(composition.animation, targetId)
  const bound = !!ref && (!!ref.track.motionPathId || trailKeys(ref).length > 0)
  const pick = (tool: DrawTool) => {
    setAt(null)
    if (!keyable(composition, targetId)) return
    const { time, set } = useTimeline.getState()
    if (tool === 'pencil' || tool === 'pen') set({ drawing: { targetId, tool }, playing: false, picked: null, open: true })
    else {
      commit(attachPath(composition, targetId, tool, undefined, t('d3t.mainCamera'), t('d3t.pathNumbered', t(`d3t.draw.${tool}`), 1), time))
      set({ open: true })
      pickPathOf(targetId)
    }
  }
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (following) return useDirector.getState().notify(t('d3t.pathFollowBlocked'))
    const r = e.currentTarget.getBoundingClientRect()
    setAt({ x: r.left - 60, y: r.top })
  }
  return (
    <>
      <button className={`d3t-draw${bound ? ' is-bound' : ''}`} title={following ? t('d3t.pathFollowBlocked') : undefined} onClick={open}>
        <IconPath /> {t('d3t.drawPath')}
      </button>
      {/* on the page itself: inside the timeline dock the menu was cut off at the dock's top edge */}
      {at && createPortal(
        <div className="d3t-menu-mask" onPointerDown={() => setAt(null)} onClick={(e) => e.stopPropagation()}>
          <div className="d3t-menu is-up" style={{ left: at.x, top: at.y }} onPointerDown={(e) => e.stopPropagation()}>
            {TOOLS.map(([tool, icon]) => (
              <button key={tool} onClick={() => pick(tool)}>{icon()}{t(`d3t.draw.${tool}`)}</button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
