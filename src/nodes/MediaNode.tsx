import type { NodeProps } from '@xyflow/react'
import { Suspense, useState, type ReactNode } from 'react'

import { t } from '../platform/i18n'
import { useLayerDrop } from '../tools/image/layerImport'
import { nodeSize } from '../canvas/layout'
import { audioToVideo, framesToVideo, imageToImage, upscaleImage } from '../generation/quickActions'
import { rate, ratingOf } from '../canvas/rating'
import { currentOutput, isEdit, nodeById, useReel, type NodeOf, type ReelNode } from '../canvas/store'
import { pickFiles, type Picked } from '../ui/files'
import { IconLayers, IconSpark, IconUpload, IconVideo, KIND_ICONS } from '../ui/icons'
import { longPreset } from '../generation/longVideo'
import { IconLong, LongProcessButton } from '../generation/ui/LongVideo'
import { MarkLayer } from '../generation/ui/Mark'
import { IconHd } from '../tools/ui/icons'
import { useActiveTool } from '../tools/mode'
import { MODES } from '../tools/ui/tools'
import { ReplaceButton } from '../tools/image/ui/Replace'
import { EditCard } from '../timeline/EditCard'
import { AudioWave } from './AudioWave'
import { Failure, Running, Stale } from './JobStatus'
import { NodeShell } from './NodeShell'
import { Pager } from './Pager'
import { VideoPlayer } from './VideoPlayer'
import '../styles/audio.css'
import '../styles/canvas.css'

const picking = (accept: string, count: number, act: (node: ReelNode, files: Picked[]) => Promise<void> | void) => async (node: ReelNode) => {
  const files = await pickFiles(accept, count > 1)
  if (files.length) await act(node, files)
}

const ACTIONS: Record<'image' | 'video' | 'audio', [string, ReactNode, (node: ReelNode) => Promise<void>][]> = {
  image: [
    ['try.imageToImage', <IconUpload size={16} />, picking('image/*', 1, (node, [file]) => imageToImage(node, file))],
    ['try.upscaleImage', <IconHd />, picking('image/*', 1, (node, [file]) => upscaleImage(node, file))],
  ],
  video: [
    ['long.preset', <IconLong />, longPreset],
    ['try.firstLastFrame', <IconLayers size={16} />, picking('image/*', 2, (node, files) => framesToVideo(node, files, 2))],
    ['try.firstFrame', <IconSpark />, picking('image/*', 1, (node, files) => framesToVideo(node, files, 1))],
  ],
  audio: [
    ['try.audioToVideo', <IconVideo size={16} />, picking('audio/*', 1, (node, [file]) => audioToVideo(node, file))],
  ],
}

function Empty({ node }: { node: ReelNode }) {
  const kind = node.type as keyof typeof ACTIONS
  const Icon = KIND_ICONS[kind]
  const pending = useReel((s) => !!node.data.prompt.trim() || s.edges.some((e) => e.target === node.id))
  if (node.data.op) return <div className="cr-op-hint">{t('tb.opHint', node.data.name)}</div>
  return (
    <div className="cr-empty">
      <div className="cr-empty-icon"><Icon size={56} /></div>
      {!pending && <div className="cr-empty-try">{t('node.try')}</div>}
      {!pending && ACTIONS[kind].map(([key, icon, act]) => <button key={key} className="cr-empty-action nodrag" onClick={() => void act(nodeById(node.id)!)}>{icon}{t(key)}</button>)}
    </div>
  )
}

function Output({ node, src, onDims }: { node: ReelNode; src: string; onDims: (w: number, h: number) => void }) {
  const patch = useReel((s) => s.patch)
  const setAspect = (w: number, h: number) => {
    onDims(w, h)
    const aspect = w / h
    if (w && h && Math.abs((node.data.aspect ?? 0) - aspect) > 0.01) patch(node.id, { aspect })
  }
  if (node.type === 'video') return <VideoPlayer id={node.id} src={src} onMeta={setAspect} />
  if (node.type === 'audio' && node.data.clips) {
    return (
      <div className="cr-clips">
        {node.data.outputs.map((clip, i) => <div key={`${clip}#${i}`} className="cr-clip"><AudioWave node={node} src={clip} tools={i === 0} /></div>)}
      </div>
    )
  }
  if (node.type === 'audio') return <AudioWave node={node} src={src} />
  return <img className="cr-media" src={src} draggable={false} onLoad={(e) => setAspect(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />
}

function ToolLayer({ node, src }: { node: ReelNode; src: string }) {
  const tool = useActiveTool(node.id)
  const Layer = tool ? MODES[tool]?.layer : undefined
  return Layer ? <Suspense fallback={null}><Layer node={node} src={src} /></Suspense> : null
}

export function MediaNode(props: NodeProps<NodeOf<'image' | 'video' | 'audio'>>) {
  const node = props as unknown as NodeOf<'image' | 'video' | 'audio'>
  const src = currentOutput(node)
  const [w, h] = nodeSize(node, src ? node.data.aspect ?? null : null)
  const [dims, setDims] = useState<{ src: string; size: string } | null>(null)
  const dropping = useLayerDrop((s) => s.target === node.id)
  if (isEdit(node)) {
    const [ew, eh] = nodeSize(node, null)
    return (
      <NodeShell node={node} width={ew} height={eh}>
        <EditCard node={node} />
        {node.data.job && <Running node={node} />}
        <Failure node={node} covered />
      </NodeShell>
    )
  }
  return (
    <NodeShell node={node} width={w} height={h} info={dims?.src === src ? dims.size : undefined}>
      {src ? <Output node={node} src={src} onDims={(dw, dh) => setDims({ src, size: `${dw} × ${dh}` })} /> : !node.data.job && !node.data.error && <Empty node={node} />}
      {src && !node.data.job && <ToolLayer node={node} src={src} />}
      {src && node.type === 'image' && <MarkLayer node={node} />}
      {src && (node.data.genKey || node.data.op) && <span className="cr-ai-badge">{t('tb.aiBadge')}</span>}
      {src && !node.data.job && !node.data.op && <ReplaceButton node={node} />}
      {node.data.job && <Running node={node} />}
      {!(node.type === 'audio' && node.data.clips) && <Pager node={node} />}
      <Failure node={node} covered={!!src} />
      {node.type === 'video' && node.data.long && <LongProcessButton node={node} />}
      <Stale node={node} />
      {dropping && <div className="cr-layer-drop" />}
      {src && !node.data.job && (
        <div className={`cr-rating nodrag${ratingOf(node) ? ' is-rated' : ''}${node.type === 'video' ? ' is-top' : ''}`}>
          {[1, 2, 3, 4, 5].map((v) => (
            <button key={v} className={v <= ratingOf(node) ? 'is-on' : ''} onClick={() => rate(node, v)}>★</button>
          ))}
        </div>
      )}
    </NodeShell>
  )
}
