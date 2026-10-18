import { useReactFlow } from '@xyflow/react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'

import { download } from '../../../platform/download'
import { t } from '../../../platform/i18n'
import type { Layer } from '../layers'
import type { ReelNode } from '../../../canvas/store'
import { IconClose, IconDownload, stroke } from '../../../ui/icons'
import { closeLayers, copyImage, hit, insert, merge, moveOut, openLayers, order, redraw, remove, reseparate, update, useLayers, visibleBox } from './layerState'
import { LayerMenu } from './LayerMenu'
import '../../../styles/image-tools.css'

const IconFlipH = () => stroke(14, <path d="M10 3v14M7.5 6L3 14h4.5zM12.5 6L17 14h-4.5z" />)
const IconFlipV = () => stroke(14, <path d="M3 10h14M6 7.5L14 3v4.5zM6 12.5l8 4.5v-4.5z" />)
const IconFit = () => stroke(14, <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />)
const IconTurn = () => stroke(14, <path d="M15.5 9A5.5 5.5 0 1 0 14 13.5M15.5 4v5h-5" />)
const IconBrush = () => stroke(14, <path d="M12.5 3.5l4 4-7 7H5.5v-4zM4 16.5h4" />)

type Corner = 'tl' | 'tr' | 'bl' | 'br'
type Drag = { kind: 'move' | Corner; i: number; x: number; y: number; layer: Layer; box: [number, number, number, number] }

const outside = (e: { clientX: number; clientY: number }, r: DOMRect) => e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom

function useKeys() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return
      const { layers, sel, clip } = useLayers.getState()
      const mod = e.ctrlKey || e.metaKey
      const act = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn() }
      if (e.key === 'Escape') return act(() => void closeLayers())
      if (e.key === ']') return act(() => order(e.shiftKey ? layers.length - 1 : sel + 1))
      if (e.key === '[') return act(() => order(e.shiftKey ? 1 : sel - 1))
      if (e.key === '}') return act(() => order(layers.length - 1))
      if (e.key === '{') return act(() => order(1))
      if (e.key === 'Delete' || e.key === 'Backspace') return act(remove)
      if (mod && e.key.toLowerCase() === 'c') return act(() => void copyImage())
      if (mod && e.key.toLowerCase() === 'd' && sel > 0) return act(() => insert(layers[sel]))
      if (mod && e.key.toLowerCase() === 'v' && clip) return act(() => insert(clip))
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])
}

function Redraw() {
  const busy = useLayers((s) => s.busy)
  const [prompt, setPrompt] = useState('')
  const go = () => { if (prompt.trim() && !busy) void redraw(prompt.trim()) }
  return (
    <div className="cr-lx-redraw" onPointerDown={(e) => e.stopPropagation()}>
      <input
        autoFocus
        value={prompt}
        placeholder={t('layers.redrawHint')}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) go() }}
      />
      <button disabled={!prompt.trim() || !!busy} onClick={go}>{busy === 'redraw' ? <span className="cr-spinner cr-spinner-sm" /> : t('tools.generate')}</button>
    </div>
  )
}

export function LayerStage({ node }: { node: ReelNode }) {
  const { layers, shapes, size: [w, h], sel, menu, busy, redrawing, clip, set } = useLayers()
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const flow = useReactFlow()
  useEffect(() => { void openLayers(node) }, [node.id])
  useKeys()
  const s = layers[sel]
  const box = s && visibleBox(s, shapes[s.src])
  const pct = (v: number, of: number) => `${(v / of) * 100}%`

  const point = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = root.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }
  const pick = (e: { clientX: number; clientY: number }) => {
    const [px, py] = point(e)
    for (let i = layers.length - 1; i > 0; i--) if (hit(layers[i], shapes[layers[i].src], px, py)) return i
    return 0
  }
  const down = (e: PointerEvent<HTMLElement>, kind: Drag['kind'] = 'move') => {
    if (e.button !== 0) return
    e.stopPropagation()
    const i = kind === 'move' ? pick(e) : sel
    set({ sel: i, menu: null, redrawing: i === sel && redrawing })
    if (i === 0 || busy) return
    root.current!.setPointerCapture(e.pointerId)
    drag.current = { kind, i, x: e.clientX, y: e.clientY, layer: layers[i], box: visibleBox(layers[i], shapes[layers[i].src]) }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const r = root.current!.getBoundingClientRect()
    const [dx, dy] = [((e.clientX - d.x) / r.width) * w, ((e.clientY - d.y) / r.height) * h]
    const l = d.layer
    if (d.kind === 'move') return update(d.i, { x: l.x + dx, y: l.y + dy })
    const [x0, y0, x1, y1] = d.box
    const [fw, fh] = [(x1 - x0) / l.w, (y1 - y0) / l.h]
    let nw = Math.max(8, l.w + (d.kind.includes('r') ? dx : -dx) / fw)
    let nh = Math.max(8, l.h + (d.kind.includes('b') ? dy : -dy) / fh)
    if (e.shiftKey) {
      const k = Math.max(nw / l.w, nh / l.h)
      nw = l.w * k
      nh = l.h * k
    }
    const [ax, ay] = [d.kind.includes('l') ? x1 : x0, d.kind.includes('t') ? y1 : y0]
    const [rx, ry] = [(ax - l.x) / l.w, (ay - l.y) / l.h]
    update(d.i, { w: nw, h: nh, x: ax - rx * nw, y: ay - ry * nh })
  }
  const up = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.kind !== 'move') return
    const l = useLayers.getState().layers[d.i]
    const [x0, y0, x1, y1] = visibleBox(l, shapes[l.src])
    const r = root.current!.getBoundingClientRect()
    if (!outside(e, r) && x1 > 0 && y1 > 0 && x0 < w && y0 < h) return
    void moveOut(node, d.i, (x, y) => flow.screenToFlowPosition({ x: r.left + (x / w) * r.width, y: r.top + (y / h) * r.height }))
  }
  if (!layers.length) return <div className="cr-lx nodrag nopan nowheel"><span className="cr-spinner" /></div>
  return (
    <div
      ref={root}
      className="cr-lx nodrag nopan nowheel"
      onPointerDown={(e) => down(e)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => { drag.current = null }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); const i = pick(e); set({ sel: i, menu: i ? { x: e.clientX, y: e.clientY } : null }) }}
    >
      {layers.map((l, i) => (
        <div
          key={i}
          className="cr-lx-layer"
          style={{
            left: pct(l.x, w),
            top: pct(l.y, h),
            width: pct(l.w, w),
            height: pct(l.h, h),
            transform: `rotate(${l.rot}deg) scale(${l.flipX ? -1 : 1}, ${l.flipY ? -1 : 1})`,
          }}
        >
          <img src={l.src} alt="" draggable={false} />
        </div>
      ))}
      {s && sel > 0 && box && (
        <>
          <div className="cr-lx-box" style={{ left: pct(box[0], w), top: pct(box[1], h), width: pct(box[2] - box[0], w), height: pct(box[3] - box[1], h) }}>
            {(['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => <span key={c} className={`is-${c}`} onPointerDown={(e) => down(e, c)} />)}
            <em>{s.redrawn ? `${t('layers.layer', sel)} · ${t('p2.layers.redrawn')}` : t('layers.layer', sel)}</em>
          </div>
          <div className="cr-lx-tools" style={{ left: pct((box[0] + box[2]) / 2, w), top: pct(box[1], h) }} onPointerDown={(e) => e.stopPropagation()}>
            <button title={t('layers.redraw')} className={redrawing ? 'is-on' : ''} onClick={() => set({ redrawing: !redrawing })}><IconBrush /></button>
            <button title={t('p2.layers.rotate')} onClick={() => update(sel, { rot: (s.rot + 90) % 360 })}><IconTurn /></button>
            <button title={t('layers.flipH')} onClick={() => update(sel, { flipX: !s.flipX })}><IconFlipH /></button>
            <button title={t('layers.flipV')} onClick={() => update(sel, { flipY: !s.flipY })}><IconFlipV /></button>
            <button title={t('tools.download')} onClick={() => download(s.src)}><IconDownload size={14} /></button>
            <button title={t('layers.fit')} onClick={() => update(sel, { x: 0, y: 0, w, h })}><IconFit /></button>
          </div>
          {redrawing && <div className="cr-lx-card" style={{ left: pct(box[0], w), top: pct(box[3], h) }}><Redraw /></div>}
        </>
      )}
      {sel === 0 && <em className="cr-lx-lock">{t('p2.layers.locked')}</em>}
      {busy === 'out' && <div className="cr-lx-busy"><span className="cr-spinner" /></div>}
      {menu && s && (
        <LayerMenu
          at={menu}
          locked={sel === 0}
          single={layers.length < 2}
          canPaste={!!clip}
          onClose={() => set({ menu: null })}
          onCopy={() => void copyImage()}
          onDuplicate={() => insert(s)}
          onPaste={() => insert(clip!)}
          onDelete={remove}
          onOrder={(to) => order(to === 'top' ? layers.length - 1 : to === 'bottom' ? 1 : to === 'up' ? sel + 1 : sel - 1)}
        />
      )}
    </div>
  )
}

export function LayerBar({ node }: { node: ReelNode }) {
  const { layers, busy } = useLayers()
  return (
    <div className="cr-lx-bar">
      <button className="cr-lx-x" title={t('tb.close')} onClick={() => void closeLayers()}><IconClose size={10} /></button>
      <span>{t('p3.layers.hint')}</span>
      <button className="cr-lx-ghost" disabled={!!busy} onClick={() => void reseparate(node)}>{t('p2.layers.reseparate')}</button>
      <button className="cr-lx-merge" disabled={!!busy || !layers.length} onClick={() => void merge(node)}>{busy === 'merge' ? t('layers.merging') : t('layers.merge')}</button>
    </div>
  )
}
