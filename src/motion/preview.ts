import { useEffect, useMemo, useState } from 'react'

import { filmChanges } from '../actionkit/film'
import { filmFrame, latest } from '../actionkit/preview'
import { api } from '../platform/comfy/api'
import { missingFiles, type MotionFilm } from './film'
import { useMotion } from './store'

const SIDE = 760

interface Look { frame: string | null; broken: boolean }

async function look(film: MotionFilm): Promise<Look> {
  let broken = false
  const get = async (path: string, init?: RequestInit) => {
    const res = await api(path, init)
    if (path.endsWith('/describe')) broken ||= !!(await res.clone().json()).checks?.some((c: { level: string }) => c.level === 'error')
    return res
  }
  const at = await filmFrame(get, film, film.poster, SIDE)
  const { path } = at.t ? at : await filmFrame(api, film, at.duration / 3, SIDE)
  return { frame: `/api${path}`, broken }
}

export function useFilmPreview(film: MotionFilm | null): Look {
  const [seen, setSeen] = useState<Look & { key: string } | null>(null)
  const ask = useMemo(() => latest(look), [])
  const installed = useMotion((s) => s.installed)
  const ready = installed && film && !missingFiles(film).length
  const key = ready ? JSON.stringify([film.made, film.values]) : ''
  useEffect(() => {
    if (!film || !key) return
    let on = true
    ask(film).then((r) => { if (on && r) setSeen({ key, ...r }) }, () => { if (on) setSeen({ key, frame: null, broken: true }) })
    return () => { on = false }
  }, [key])
  const now = key ? seen : null
  return { frame: now?.frame ?? null, broken: !!now?.broken && filmChanges(film!).length > 0 }
}
