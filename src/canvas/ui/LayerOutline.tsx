import type { DragEvent } from 'react'

import { t } from '../../platform/i18n'
import { canImport, isLayered } from '../../tools/image/layerImport'
import type { ReelNode } from '../store'
import { importToLayers, layerToCanvas, useLayers } from '../../tools/image/ui/layerState'
import { useTool } from '../../tools/mode'
import { toast } from '../../ui/Toast'
import '../../styles/canvas.css'

const MIME = 'application/x-comfyreel-layer-outline'

type Payload = { kind: 'node'; id: string } | { kind: 'layer'; node: string; src: string }

const has = (e: DragEvent) => e.dataTransfer.types.includes(MIME)

const read = (e: DragEvent): Payload | null => {
  const raw = e.dataTransfer.getData(MIME)
  return raw ? JSON.parse(raw) : null
}

const write = (e: DragEvent, p: Payload) => {
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData(MIME, JSON.stringify(p))
}

const accept = (e: DragEvent) => {
  if (!has(e)) return false
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  return true
}

const failed = () => toast(t('p5.layers.failed'), true)

const layerLabel = (i: number) => (i ? t('layers.layer', i) : t('p5.layers.background'))

export const layerHits = (n: ReelNode, q: string) => (isLayered(n)
  ? n.data.outputs.map((src, i) => ({ src, i })).reverse().filter(({ i }) => !q || `${layerLabel(i)} #${i + 1}`.toLowerCase().includes(q))
  : [])

export const nodeDrag = (n: ReelNode) => (canImport(n) ? { draggable: true, onDragStart: (e: DragEvent) => write(e, { kind: 'node', id: n.id }) } : {})

export function compositionDrop(n: ReelNode, over: boolean, setOver: (id: string | null) => void, expand: () => void) {
  if (!isLayered(n)) return {}
  return {
    onDragOver: (e: DragEvent) => { if (accept(e) && !over) setOver(n.id) },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(null) },
    onDrop: (e: DragEvent) => {
      setOver(null)
      const p = read(e)
      if (!p) return
      e.preventDefault()
      e.stopPropagation()
      if (p.kind === 'node') void importToLayers(p.id, n.id).then((ok) => (ok ? expand() : failed()))
    },
  }
}

export const listDrop = {
  onDragOver: (e: DragEvent) => { accept(e) },
  onDrop: (e: DragEvent) => {
    const p = read(e)
    if (!p) return
    e.preventDefault()
    e.stopPropagation()
    if (p.kind === 'layer') void layerToCanvas(p.node, p.src).then((ok) => { if (!ok) failed() })
  },
}

export function LayerRows({ node, depth, query, onFocus }: { node: ReelNode; depth: number; query: string; onFocus: (n: ReelNode) => void }) {
  const open = useTool((s) => s.node === node.id && s.tool === 'layerEdit')
  const sel = useLayers((s) => (s.node === node.id ? s.layers[s.sel]?.src : undefined))
  const pick = (src: string) => {
    onFocus(node)
    if (!open) return
    const { layers, set } = useLayers.getState()
    const j = layers.findIndex((l) => l.src === src)
    if (j >= 0) set({ sel: j, menu: null })
  }
  return layerHits(node, query).map(({ src, i }) => {
    const locked = i === 0
    const active = open && !locked && sel === src
    return (
      <button
        key={src}
        className={`cr-layer-row${active ? ' is-active' : ''}`}
        style={{ paddingLeft: depth * 22 + 28 }}
        title={layerLabel(i)}
        aria-pressed={active}
        aria-disabled={locked}
        draggable={!locked}
        onDragStart={(e) => { if (locked) e.preventDefault(); else write(e, { kind: 'layer', node: node.id, src }) }}
        onDragOver={accept}
        onDrop={(e) => { if (read(e)?.kind !== 'layer') return; e.preventDefault(); e.stopPropagation() }}
        onClick={() => pick(src)}
      >
        <img className="cr-layer-thumb" src={src} loading="lazy" draggable={false} />
        <span className="cr-tree-name">{layerLabel(i)}</span>
      </button>
    )
  })
}
