import { useEffect, useState } from 'react'

import { deriveOp } from '../../../canvas/derive'
import { t } from '../../../platform/i18n'
import { uploadCanvas, videoDims } from '../../../platform/media'
import type { Op } from '../../ops'
import type { ReelNode } from '../../../canvas/store'
import { pickFiles } from '../../../ui/files'
import { IconClose } from '../../../ui/icons'
import { useTool } from '../../mode'
import { Go, Panel } from '../../ui/Panel'
import { HistoryPicker } from '../../image/ui/Replace'
import { MAX_MARKS, resetSubject, useSubject, type SubjectMark, type SubjectTool } from './SubjectMarks'

export type SubjectMode = 'remove' | 'modify' | 'replace'

const TOOLS: SubjectTool[] = ['point', 'box', 'brush', 'eraser']

function centerOf(m: SubjectMark): [number, number] {
  const pts = m.strokes.filter((s) => !s.erase).flatMap((s) => s.pts)
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
}

async function brushMask(m: SubjectMark, width: number, height: number): Promise<string> {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d')!
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.strokeStyle = '#fff'
  for (const s of m.strokes) {
    g.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'
    g.lineWidth = s.width * width
    g.beginPath()
    s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * width, y * height) : g.moveTo(x * width, y * height)))
    if (s.pts.length === 1) g.lineTo(s.pts[0][0] * width + 0.1, s.pts[0][1] * height)
    g.stroke()
  }
  return uploadCanvas(c, 'subject-mask.png')
}

function MarkRow({ mark, i, mode, active }: { mark: SubjectMark; i: number; mode: SubjectMode; active: boolean }) {
  const { marks, set } = useSubject()
  const [history, setHistory] = useState(false)
  const patch = (part: Partial<SubjectMark>) => set({ marks: marks.map((m, j) => (j === i ? { ...m, ...part } : m)) })
  const upload = async () => {
    const [file] = await pickFiles('image/*', false)
    if (file) patch({ image: file.url })
  }
  return (
    <div className={`cr-sm-row${active ? ' is-active' : ''}`} onClick={() => set({ active: i })}>
      <b>{i + 1}</b>
      {mode === 'modify' && <input placeholder={t('sm.describe')} value={mark.text} onChange={(e) => patch({ text: e.target.value })} />}
      {mode === 'replace' && (
        <span className="cr-sm-src">
          {mark.image ? <img src={mark.image} alt="" /> : t('sm.subject')}
          <button onClick={() => void upload()}>{t('sm.upload')}</button>
          <button onClick={() => setHistory(true)}>{t('sm.history')}</button>
        </span>
      )}
      {mode === 'remove' && <span className="cr-sm-src">{t('sm.markN', i + 1)}</span>}
      <button className="cr-sm-del" title={t('sm.removeMark')} onClick={(e) => { e.stopPropagation(); set({ marks: marks.filter((_, j) => j !== i), active: -1 }) }}><IconClose size={12} /></button>
      {history && <HistoryPicker kind="image" onClose={() => setHistory(false)} onPick={(src) => { setHistory(false); patch({ image: src }) }} />}
    </div>
  )
}

export function SubjectPanel({ node, src, mode }: { node: ReelNode; src: string; mode: SubjectMode }) {
  const { marks, active, tool, size, set } = useSubject()
  const close = useTool((s) => s.close)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    resetSubject()
    useSubject.setState({ tool: 'point' })
    const video = document.querySelector<HTMLVideoElement>(`.react-flow__node[data-id="${node.id}"] video`)
    video?.pause()
    if (video) video.currentTime = 0
    return resetSubject
  }, [node.id, mode])
  const missing = mode === 'modify' ? marks.some((m) => !m.text.trim()) : mode === 'replace' && marks.some((m) => !m.image)
  const title = t(mode === 'remove' ? 'tools.removeObject' : `vt.subject.${mode}`)
  const go = async () => {
    setBusy(true)
    try {
      const [w, h] = await videoDims(src)
      const out: Extract<Op, { type: 'subjectEdit' }>['marks'] = []
      for (const m of marks) {
        const base = { text: m.text.trim(), ...(m.image ? { image: m.image } : {}) }
        if (m.strokes.length) out.push({ ...base, points: [centerOf(m)], mask: await brushMask(m, w, h) })
        else out.push({ ...base, points: m.points, ...(m.box ? { box: m.box } : {}) })
      }
      deriveOp(node, { type: 'subjectEdit', marks: out, ...(mode === 'remove' ? { remove: true } : {}) }, title, 'video')
      close()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel title={title} className="cr-tp-video">
      <div className="cr-sm-tools cr-tp-chips">
        {TOOLS.map((k) => <button key={k} className={tool === k ? 'is-active' : ''} onClick={() => set({ tool: k })}>{t(`sm.tool.${k}`)}</button>)}
        {(tool === 'brush' || tool === 'eraser') && (
          <input
            type="range"
            min={0.005}
            max={0.1}
            step={0.005}
            value={size}
            aria-label={t('sm.size')}
            onChange={(e) => set({ size: Number(e.target.value) })}
          />
        )}
        <button disabled={!marks.length} onClick={resetSubject}>{t('vt.reset')}</button>
      </div>
      <div className="cr-tp-note">{mode === 'remove' ? t('sm.removeTip') : t('sm.markTip', MAX_MARKS)}</div>
      {marks.length > 0 && <div className="cr-sm-rows">{marks.map((m, i) => <MarkRow key={i} mark={m} i={i} mode={mode} active={i === active} />)}</div>}
      {missing && <div className="cr-tp-note is-error">{t(mode === 'modify' ? 'sm.needText' : 'sm.needImage')}</div>}
      <Go label={t('vt.subject.submit')} disabled={busy || !marks.length || missing} onClick={() => void go()} />
    </Panel>
  )
}
