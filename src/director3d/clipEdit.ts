import { newId, type CharacterTrack, type Composition, type MotionClip } from './model'

const r2 = (n: number) => Math.round(n * 100) / 100

function withClips(c: Composition, trackId: string, fn: (clips: MotionClip[]) => MotionClip[]): Composition {
  return {
    ...c,
    animation: {
      ...c.animation,
      characterTracks: c.animation.characterTracks.map((tr): CharacterTrack => (tr.id === trackId ? { ...tr, motionClips: fn(tr.motionClips).sort((a, b) => a.start - b.start) } : tr)),
    },
  }
}

export const patchClip = (c: Composition, trackId: string, id: string, patch: Partial<MotionClip>) => withClips(c, trackId, (clips) => clips.map((m) => (m.id === id ? { ...m, ...patch } : m)))

export const deleteClip = (c: Composition, trackId: string, id: string) => withClips(c, trackId, (clips) => clips.filter((m) => m.id !== id))

export function splitClip(c: Composition, trackId: string, id: string, at: number): Composition {
  return withClips(c, trackId, (clips) => clips.flatMap((m) => {
    if (m.id !== id || at <= m.start + 0.05 || at >= m.end - 0.05) return [m]
    const played = (at - m.start) * (m.speed ?? 1) + (m.offset ?? 0)
    return [{ ...m, end: r2(at) }, { ...m, id: newId(), start: r2(at), offset: r2(played) }]
  }))
}

export function dragClip(c: Composition, trackId: string, id: string, mode: 'move' | 'start' | 'end', delta: number): Composition {
  const clips = c.animation.characterTracks.find((tr) => tr.id === trackId)!.motionClips
  const m = clips.find((x) => x.id === id)!
  const layer = clips.filter((x) => x.id !== id && (x.layer ?? 0) === (m.layer ?? 0))
  const lo = Math.max(0, ...layer.filter((x) => x.end <= m.start + 1e-3).map((x) => x.end))
  const hi = Math.min(c.animation.duration, ...layer.filter((x) => x.start >= m.end - 1e-3).map((x) => x.start))
  if (mode === 'end') return patchClip(c, trackId, id, { end: r2(Math.max(m.start + 0.1, Math.min(hi, m.end + delta))) })
  if (mode === 'start') {
    const start = r2(Math.min(m.end - 0.1, Math.max(lo, m.start + delta)))
    return patchClip(c, trackId, id, { start, offset: r2(Math.max(0, (m.offset ?? 0) + (start - m.start) * (m.speed ?? 1))) })
  }
  const start = r2(Math.min(hi - (m.end - m.start), Math.max(lo, m.start + delta)))
  return patchClip(c, trackId, id, { start, end: r2(start + m.end - m.start) })
}

export function duplicateClip(c: Composition, trackId: string, id: string): Composition {
  return withClips(c, trackId, (clips) => {
    const m = clips.find((x) => x.id === id)!
    const length = m.end - m.start
    const start = r2(m.end)
    const end = r2(Math.min(c.animation.duration, start + length))
    const rest = clips.filter((x) => (x.layer ?? 0) !== (m.layer ?? 0) || x.locked || x.end <= start || x.start >= end)
    return end - start < 0.05 ? clips : [...rest, { ...m, id: newId(), start, end }]
  })
}
