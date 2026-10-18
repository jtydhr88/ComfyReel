import { NodeToolbar, Position } from '@xyflow/react'
import { useRef, useState, type RefObject } from 'react'

import { canGenerate, missingInput, notInstalled, writes } from '../generate'
import { t } from '../../platform/i18n'
import { run } from '../jobs'
import { allMaterials, markUsed, materialName, materialOf, useMaterials, type MaterialKind } from '../materials'
import { SPEECH_MODELS } from '../models'
import { stopJob } from '../../nodes/JobStatus'
import { readsPrompt } from '../../tools/ops'
import { edgeId, isEdit, isKind, useReel, type NodeOf, type ReelNode } from '../../canvas/store'
import { nodeStyle, placeStyle, styleNodeOf, swapStyle } from '../styleNode'
import { AiEdit } from '../../timeline/AiEdit'
import { AttachmentChips } from './Attachments'
import { AdvancedSettings, IconSliders } from './AutoLink'
import { LensPicker } from './LensPicker'
import { CameraChip } from './CameraPresets'
import { CharacterChip } from './LibraryChips'
import { MarkChip } from './Mark'
import { MaterialLibrary } from './MaterialLibrary'
import { ModelPicker } from './ModelPicker'
import { ModePicker } from './ModePicker'
import { OpCard } from './OpCard'
import { presetLabel, presetOf, PresetPicker } from './PresetPicker'
import { PromptBox } from './PromptBox'
import { DirectorStyleButton } from './DirectorStyle'
import { OptimizeButton } from './Optimize'
import { CharCount, FillerChip, PauseChip, TranslateButton } from './PromptTools'
import { PickBanner, RefPicker, RefThumbs } from './RefPicker'
import { SettingsPicker } from './SettingsPicker'
import { TextModelPicker } from './TextModelPicker'
import { VoiceButton } from '../../audio/ui/VoiceDialog'
import { accepted } from '../refs'
import { ModelWarning, RefNotice, StyleWarning, UnusedRefs } from './Warnings'
import { IconArrowUp, IconBrush, IconClose, IconSpark, IconStop } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { attempt, toast } from '../../ui/Toast'
import { ScriptPresetChip } from '../../script/ui/ScriptPresetChip'
import { confirmRegenerate } from '../../script/ui/confirm'
import '../../styles/generation.css'

function MaterialPicker({ node }: { node: NodeOf<'image' | 'video'> }) {
  const patch = useReel((s) => s.patch)
  useReel((s) => s.edges)
  useMaterials((s) => s.custom)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const video = isKind(node, 'video') ? node : null
  const kind: MaterialKind = video ? 'effect' : 'style'
  const styled = video ? undefined : styleNodeOf(node.id)
  const current = video ? materialOf(video.data.settings.effect) : nodeStyle(node)
  const setStyle = (id?: string) => {
    if (!id) useReel.getState().onEdgesChange([{ type: 'remove', id: edgeId(styled!.id, node.id) }])
    else if (styled) swapStyle(styled.id, materialOf(id)!)
    else placeStyle(materialOf(id)!, node.position, node)
  }
  const set = (id?: string) => {
    if (!video) setStyle(id)
    else {
      patch(node.id, { settings: { ...video.data.settings, effect: id } })
      if (id) markUsed(id)
    }
    setOpen(false)
  }
  const Icon = kind === 'style' ? IconBrush : IconSpark
  const blocked = !!video?.data.settings.cameras?.length
  return (
    <>
      <button
        ref={ref}
        className={`cr-chip${current ? ' cr-chip-op' : ''}${blocked ? ' is-blocked' : ''}`}
        title={blocked ? t('pchip.cameraBlocksEffect') : undefined}
        onClick={() => (blocked ? toast(t('pchip.cameraSet')) : setOpen(!open))}
      >
        <Icon size={14} />{current ? materialName(current) : t(kind === 'style' ? 'gen.style' : 'materials.effect')}
        {current && <span className="cr-chip-x" onClick={(e) => { e.stopPropagation(); set(undefined) }}><IconClose size={10} /></span>}
      </button>
      {kind === 'style' ? open && <MaterialLibrary kind="style" current={current?.id} onPick={set} onClose={() => setOpen(false)} /> : (
        <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-styles">
          {allMaterials().filter((m) => m.kind === kind).map((m) => (
            <button key={m.id} className={m.id === current?.id ? 'is-active' : ''} title={m.prompt} onClick={() => set(m.id)}>{materialName(m)}</button>
          ))}
        </Popover>
      )}
    </>
  )
}
function needText(node: ReelNode): string {
  const need = missingInput(node)
  if (!need) return ''
  return node.type === 'video' && !node.data.op && node.data.settings.mode === 'text' && need === 'promptOrMedia' ? t('parity.need.textMode') : t(`parity.need.${need}`)
}

function Chips({ node, area }: { node: ReelNode; area: RefObject<HTMLDivElement | null> }) {
  const { op } = node.data
  const preset = presetOf(op)
  const speech = node.type === 'audio' && SPEECH_MODELS.includes(node.data.model)
  return (
    <div className="cr-gen-refs">
      {op && !isEdit(node) && (
        <span className="cr-chip cr-chip-op">
          {preset ? t('gen.presetWith', presetLabel(preset)) : node.data.name}
          {readsPrompt(op) && <button onClick={() => useReel.getState().patch(node.id, { op: undefined })}><IconClose size={10} /></button>}
        </span>
      )}
      {speech ? <><PauseChip node={node} area={area} /><FillerChip node={node} area={area} /></> : accepted(node).length > 0 && <RefPicker node={node} />}
      {(node.type === 'image' || node.type === 'video') && !op && <MarkChip node={node} area={area} />}
      {node.type === 'script' && <ScriptPresetChip value={node.data.settings.preset} onChange={(preset) => useReel.getState().patch(node.id, { settings: { ...node.data.settings, preset } })} />}
      {node.type === 'image' && !op && <MaterialPicker node={node} />}
      {node.type === 'video' && !op && <MaterialPicker node={node} />}
      {node.type === 'video' && !op && accepted(node).includes('image') && <CharacterChip node={node} />}
      {node.type === 'video' && !op && <CameraChip node={node} area={area} />}
      {node.type === 'video' && !op && <AttachmentChips node={node} />}
      <ModelWarning node={node} />
      <UnusedRefs node={node} />
      <StyleWarning node={node} />
    </div>
  )
}

export function GenPanel({ node }: { node: ReelNode }) {
  useReel((s) => s.edges)
  const area = useRef<HTMLDivElement>(null)
  const [advanced, setAdvanced] = useState(false)
  const running = !!node.data.job
  const ready = canGenerate(node)
  const submit = () => (running ? attempt(stopJob(node)) : ready && void confirmRegenerate(node).then((ok) => ok && run(node.id)))
  const { op } = node.data
  const speech = node.type === 'audio' && SPEECH_MODELS.includes(node.data.model)
  const media = node.type === 'image' || node.type === 'video' || node.type === 'audio'
  const fixed = !!op && !isEdit(node) && !readsPrompt(op)
  return (
    <NodeToolbar nodeId={node.id} position={Position.Bottom} offset={20} isVisible className="cr-gen nodrag nowheel">
      <Chips node={node} area={area} />
      <RefThumbs node={node} />
      {isEdit(node) ? <AiEdit node={node} /> : fixed ? <OpCard node={node} /> : <PromptBox node={node} area={area} onSubmit={submit} />}
      {!isEdit(node) && <div className="cr-gen-bar">
        {!op && (writes(node) ? <TextModelPicker node={node} /> : <ModelPicker node={node} />)}
        {!op && node.type === 'video' && <ModePicker node={node} />}
        {!op && media && (
          <>
            <span className="cr-gen-sep" />
            {speech && <VoiceButton node={node} />}
            <SettingsPicker node={node} />
          </>
        )}
        {node.type === 'image' && op?.type === 'scene' && <SettingsPicker node={node} />}
        <span className="cr-gen-fill" />
        {node.type === 'image' && (!op || presetOf(op)) && <PresetPicker node={node} />}
        {node.type === 'image' && !op && <LensPicker node={node} />}
        {!fixed && <TranslateButton node={node} />}
        {node.type === 'video' && !op && <DirectorStyleButton node={node} />}
        {!op && node.type === 'video' && <OptimizeButton node={node} />}
        {(node.type === 'image' || node.type === 'video') && !op && (
          <button className={`cr-gen-icon${advanced ? ' is-on' : ''}`} title={t('autolink.advanced')} onClick={() => setAdvanced(!advanced)}><IconSliders /></button>
        )}
        {speech && <CharCount node={node} />}
        <button
          className={`cr-gen-go${running ? ' is-running' : ''}`}
          disabled={!running && !ready}
          onClick={submit}
          title={running ? t('gen.stop') : notInstalled(node).length ? t('models.notInstalled', notInstalled(node)[0]) : needText(node) || t('gen.generate')}
        >
          {running ? <IconStop /> : <IconArrowUp />}
        </button>
      </div>}
      {advanced && (node.type === 'image' || node.type === 'video') && !op && <AdvancedSettings node={node} />}
      <PickBanner node={node} />
      <RefNotice />
    </NodeToolbar>
  )
}
