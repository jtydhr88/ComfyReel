import { NodeToolbar, Position, type NodeProps } from '@xyflow/react'
import { useRef, useState } from 'react'

import { groupNodes } from '../canvas/commands'
import { derive, linkUpstream } from '../canvas/derive'
import { t } from '../platform/i18n'
import { BASE } from '../canvas/layout'
import { upstream, useReel, type NodeOf } from '../canvas/store'
import { pickFiles } from '../ui/files'
import { IconAudio, IconChevronRight, IconImage, IconText, IconVideo } from '../ui/icons'
import { FormatBar, RichModal, RichText } from '../storyboard/ui/RichText'
import { Failure, Running } from './JobStatus'
import { NodeShell } from './NodeShell'

function Versions({ node }: { node: NodeOf<'text'> }) {
  const patch = useReel((s) => s.patch)
  const { text } = node.data
  const versions = node.data.versions ?? []
  const at = versions.indexOf(text)
  const list = at < 0 ? [...versions, text] : versions
  const i = at < 0 ? list.length - 1 : at
  const go = (step: number) => patch(node.id, { versions: list, text: list[(i + step + list.length) % list.length] })
  return (
    <div className="cr-pager nodrag">
      <button onClick={() => go(-1)} style={{ transform: 'scaleX(-1)' }}><IconChevronRight /></button>
      <span>{i + 1}/{list.length}</span>
      <button onClick={() => go(1)}><IconChevronRight /></button>
    </div>
  )
}

export function TextNode(props: NodeProps<NodeOf<'text'>>) {
  const node = props as unknown as NodeOf<'text'>
  const patch = useReel((s) => s.patch)
  const editor = useRef<HTMLDivElement>(null)
  const [writing, setWriting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const alone = useReel((s) => s.nodes.filter((n) => n.selected).length === 1)
  const empty = !node.data.text && !writing && !node.data.job

  const describeImage = async () => {
    if (!linkUpstream(node, await pickFiles('image/*', false))) return
    patch(node.id, { prompt: t('text.describePrompt') })
    groupNodes([...upstream(node.id).map((n) => n.id), node.id], t('text.describe'))
  }
  const toVideo = () => groupNodes([node.id, derive(node, 'video', { prompt: t('sp.textToVideoPrompt') }, false)], t('text.toVideo'))
  const toMusic = () => {
    patch(node.id, { text: t('sp.textToMusicPrompt') })
    groupNodes([node.id, derive(node, 'audio', { model: 'ace-step' }, false)], t('text.toMusic'))
  }

  return (
    <NodeShell node={node} width={BASE} height={BASE}>
      <div className="cr-text-node" style={{ background: node.data.bg }}>
        <RichText value={node.data.text} editor={editor} onChange={(text) => patch(node.id, { text })} onFocus={() => setWriting(true)} onBlur={() => setWriting(false)} />
      </div>
      {empty && !node.data.error && (
        <div className="cr-empty cr-text-try">
          <div className="cr-empty-icon"><IconText size={56} /></div>
          <div className="cr-empty-try">{t('node.try')}</div>
          <button className="cr-empty-action nodrag" onClick={() => { setWriting(true); setTimeout(() => editor.current?.focus()) }}><IconText size={16} />{t('text.write')}</button>
          <button className="cr-empty-action nodrag" onClick={toVideo}><IconVideo size={16} />{t('text.toVideo')}</button>
          <button className="cr-empty-action nodrag" onClick={() => void describeImage()}><IconImage size={16} />{t('text.describe')}</button>
          <button className="cr-empty-action nodrag" onClick={toMusic}><IconAudio size={16} />{t('text.toMusic')}</button>
        </div>
      )}
      {(node.data.versions?.length ?? 0) > 1 && !node.data.job && <Versions node={node} />}
      {node.data.job && <Running node={node} />}
      <Failure node={node} covered={!empty} />
      <NodeToolbar position={Position.Top} offset={40} isVisible={!!props.selected && alone && !node.data.job} className="cr-nt nodrag nowheel">
        <FormatBar node={node} editor={editor} onExpand={() => setExpanded(true)} />
      </NodeToolbar>
      {expanded && <RichModal node={node} onClose={() => setExpanded(false)} />}
    </NodeShell>
  )
}
