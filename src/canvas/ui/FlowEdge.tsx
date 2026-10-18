import { BaseEdge, getBezierPath, useStore, type EdgeProps } from '@xyflow/react'

import '../../styles/canvas.css'

const SPAN = 36
const STEPS = 6
const PEAK = 0.9

const COMET = Array.from({ length: STEPS }, (_, i) => {
  const before = (PEAK * i) / STEPS
  const after = (PEAK * (i + 1)) / STEPS
  const lead = (SPAN * i) / STEPS
  return { dash: `0 ${lead} ${SPAN - lead} ${100 - SPAN}`, opacity: (after - before) / (1 - before) }
})

export function FlowEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, interactionWidth }: EdgeProps) {
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  const lit = useStore((s) => !!(s.nodeLookup.get(source)?.selected || s.nodeLookup.get(target)?.selected))
  return (
    <>
      <BaseEdge id={id} path={path} className={lit ? 'is-lit' : undefined} interactionWidth={interactionWidth} />
      {lit && (
        <g className="cr-edge-flow">
          <path d={path} pathLength={300} strokeDasharray={`${SPAN} ${100 - SPAN}`} strokeWidth={10} strokeOpacity={0.07} strokeLinecap="round" />
          <path d={path} pathLength={300} strokeDasharray={`${SPAN} ${100 - SPAN}`} strokeWidth={6} strokeOpacity={0.12} strokeLinecap="round" />
          {COMET.map((c) => <path key={c.dash} d={path} pathLength={300} strokeDasharray={c.dash} strokeWidth={4} strokeOpacity={c.opacity} />)}
        </g>
      )}
    </>
  )
}
