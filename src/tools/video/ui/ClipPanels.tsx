import { useEffect, useState } from 'react'

import { derive } from '../../../canvas/derive'
import { grabFrame } from '../frames'
import { EXTEND_MIN } from '../videoEdit'
import { t } from '../../../platform/i18n'
import { videoDims } from '../../../platform/media'
import { VIDEO_DURATIONS } from '../../../generation/models'
import type { ReelNode } from '../../../canvas/store'
import { ClipBar, type Range } from './ClipBar'
import { useTool } from '../../mode'
import { Chips, Go, Panel } from '../../ui/Panel'

const MAX_RANGES = 5
const RESHOOT_MIN = 4.1
const RESHOOT_MAX = 30
const RESHOOT_SPAN = 5
const EXTEND_MAX = 30

export function useMeta(src: string) {
  const [meta, setMeta] = useState<[number, number, number]>([0, 0, 0])
  useEffect(() => { void videoDims(src).then(setMeta) }, [src])
  return meta
}

export const useLength = (src: string) => useMeta(src)[2]

const round = (v: number) => Math.round(v * 10) / 10

const frameAt = (src: string, at: number, length: number) => grabFrame(src, at >= length - 0.05 ? 'last' : 'current', at)

export function ExtendPanel({ node, src }: { node: ReelNode; src: string }) {
  const length = useLength(src)
  const [range, setRange] = useState<Range>([0, 0])
  const [prompt, setPrompt] = useState('')
  const [seconds, setSeconds] = useState(5)
  const [join, setJoin] = useState(true)
  const [busy, setBusy] = useState(false)
  const close = useTool((s) => s.close)
  useEffect(() => setRange([0, round(Math.min(length, EXTEND_MAX))]), [length])
  const span = range[1] - range[0]
  const hint = span <= EXTEND_MIN + 0.05 ? t('pav.extendMin', EXTEND_MIN) : span >= EXTEND_MAX - 0.05 && length > EXTEND_MAX ? t('pav.extendMax', EXTEND_MAX) : t('clip.extendAt', range[1].toFixed(1))
  const go = async () => {
    setBusy(true)
    try {
      const { url } = await frameAt(src, range[1], length)
      const until = range[1] < length - 0.05 ? range[1] : 0
      derive(node, 'video', { op: { type: 'extend', frame: url, seconds, join, ...(until ? { until } : {}) }, name: t('pav.extendName', node.data.name), prompt: prompt.trim() })
      close()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel title={t('tb.video.extend')} className="cr-tp-video">
      <h4>{t('clip.extendFrom')}</h4>
      <ClipBar id={node.id} src={src} length={length} ranges={[range]} max={1} min={EXTEND_MIN} longest={EXTEND_MAX} onChange={([r]) => setRange(r)} />
      <div className="cr-clipbar-info"><span>{range[0].toFixed(1)}s – {range[1].toFixed(1)}s</span><span>{hint}</span></div>
      <textarea className="cr-tp-prompt" placeholder={t('tb.video.extendHint')} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <h4>{t('gen.duration')}</h4>
      <Chips values={VIDEO_DURATIONS} value={seconds} label={(v) => `${v}s`} onPick={setSeconds} />
      <label className="cr-tp-toggle"><input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} />{t('tb.video.join')}</label>
      <Go label={t('clip.extendGo')} disabled={busy || length < EXTEND_MIN || span < EXTEND_MIN - 0.05 || span > EXTEND_MAX + 0.05} onClick={() => void go()} />
    </Panel>
  )
}

export function ReshootPanel({ node, src }: { node: ReelNode; src: string }) {
  const length = useLength(src)
  const [ranges, setRanges] = useState<Range[]>([])
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const close = useTool((s) => s.close)
  const go = async () => {
    setBusy(true)
    try {
      const picked = ranges.length ? ranges : [[0, length] as Range]
      const segments = []
      for (const [start, end] of picked) {
        const first = await frameAt(src, start, length)
        const last = await frameAt(src, end, length)
        segments.push({ start, end, first: first.url, last: last.url })
      }
      derive(node, 'video', { op: { type: 'reshoot', segments }, name: t('pav.reshootName', node.data.name), prompt: prompt.trim() })
      close()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel title={t('tb.video.reshoot')} className="cr-tp-video">
      <ClipBar id={node.id} src={src} length={length} ranges={ranges} max={MAX_RANGES} min={RESHOOT_MIN} longest={RESHOOT_MAX} span={RESHOOT_SPAN} onChange={setRanges} />
      <div className="cr-clipbar-info">
        <span>{ranges.length ? t('clip.reshootLength', ranges.reduce((s, [a, b]) => s + b - a, 0).toFixed(1), length.toFixed(1)) : t('clip.whole')}</span>
        <span>{t('clip.count', ranges.length, MAX_RANGES)}</span>
      </div>
      <textarea className="cr-tp-prompt" placeholder={t(ranges.length ? 'tb.video.reshootHint' : 'clip.wholeHint')} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <Go disabled={busy || !length} onClick={() => void go()} />
    </Panel>
  )
}
