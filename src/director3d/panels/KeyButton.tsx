import { useMemo } from 'react'

import { t } from '../../platform/i18n'
import { commit } from '../edit'
import type { Composition, TrackProperty } from '../model'
import { useDirector } from '../store'
import { sameTime, sampleComposition } from '../timeline'
import { IconDiamond } from '../timelineIcons'
import { useTimeline } from '../timelineState'
import { deleteKey, keyTimes, setKey, trackFor } from '../trackEdit'

export function useShown(): Composition {
  const c = useDirector((s) => s.composition)!
  const open = useTimeline((s) => s.open)
  const time = useTimeline((s) => s.time)
  return useMemo(() => (open ? sampleComposition(c, time) : c), [c, open, time])
}

export function KeyButton({ id, prop }: { id: string; prop: TrackProperty }) {
  const c = useDirector((s) => s.composition)!
  const { open, time, set } = useTimeline()
  const ref = trackFor(c.animation, id)
  if (!open || !ref) return null
  const at = keyTimes(ref, prop).find((k) => sameTime(k, time))
  const toggle = () => {
    if (at !== undefined) {
      commit(deleteKey(c, ref, prop, at))
      return set({ picked: null })
    }
    commit(setKey(c, id, [prop], time, t('d3t.mainCamera')))
    set({ picked: { kind: 'key', trackId: ref.track.id, prop, time } })
  }
  const label = t(at !== undefined ? 'd3t.removeKey' : 'd3t.addKey')
  return (
    <button type="button" className={`d3-key-btn${at !== undefined ? ' is-on' : ''}`} onClick={toggle} aria-label={label} title={label}>
      <IconDiamond size={12} filled={at !== undefined} />
    </button>
  )
}
