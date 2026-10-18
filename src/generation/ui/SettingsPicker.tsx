import { useRef, useState } from 'react'

import { tunable } from '../generate'
import { t } from '../../platform/i18n'
import {
  AUDIO_DURATIONS,
  AUTO_RATIO,
  BACKGROUNDS,
  CLONE_MODELS,
  COUNTS,
  IMAGE_RATIOS,
  missingIn,
  modelOf,
  QUALITIES,
  RESOLUTIONS,
  SFX_DURATIONS,
  SPEECH_MODELS,
  VIDEO_RATIOS,
  type MediaKind,
} from '../models'
import type { AudioSettings, ImageSettings, Settings, VideoSettings } from '../settings'
import { LONG_RANGE, LONG_RESOLUTIONS } from '../longVideo'
import { PITCH, VOICE_FX } from '../../audio/speech'
import { currentOutput, upstream, useReel, type NodeOf } from '../../canvas/store'
import { IconChevron, IconClock, IconFrame } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { Options, OptionSlider } from './Options'
import { VoiceEffects } from '../../audio/ui/VoiceEffects'

const quality = (q: string) => t(`quality.${q}`)
const ratioLabel = (r: string) => (r === AUTO_RATIO ? t('gen.ratioAuto') : r)

type Setter<S> = (part: Partial<S>) => void

function videoSummary(s: VideoSettings): string {
  if (s.mode === 'long') return [ratioLabel(s.ratio), s.resolution.toUpperCase(), quality(s.quality), `${s.duration}s`].join(' · ')
  return [ratioLabel(s.ratio), quality(s.quality), `${s.duration}s`, t('gen.videoCountN', s.count)].filter(Boolean).join(' · ')
}

function summary(node: NodeOf<MediaKind>): string {
  if (node.type === 'audio') {
    const s = node.data.settings
    return SPEECH_MODELS.includes(node.data.model) ? `${(s.speed ?? 1).toFixed(2)}x` : `${s.duration}s`
  }
  if (node.type === 'video') return videoSummary(node.data.settings)
  const s = node.data.settings
  if (node.data.op?.type === 'scene') return [s.ratio, s.resolution].join(' · ')
  const size = s.size ? s.size.join('×') : s.ratio
  return [size, tunable(node.data.model) && quality(s.quality), !s.size && s.resolution, t('gen.countN', s.count)].filter(Boolean).join(' · ')
}

function ImageOptions({ node, s, set }: { node: NodeOf<'image'>; s: ImageSettings; set: Setter<ImageSettings> }) {
  return (
    <>
      {tunable(node.data.model) && <Options title={t('gen.quality')} values={QUALITIES} value={s.quality} label={quality} onPick={(quality) => set({ quality })} />}
      <Options title={t('gen.resolution')} values={RESOLUTIONS} value={s.resolution} label={(v) => v} onPick={(resolution) => set({ resolution })} />
      <Options title={t('gen.background')} values={BACKGROUNDS} value={s.background ?? 'auto'} label={(v) => t(`gen.background.${v}`)} onPick={(background) => set({ background })} />
      <Options title={t('gen.ratio')} values={IMAGE_RATIOS} value={s.ratio} label={(v) => v} onPick={(ratio) => set({ ratio })} grid />
      <Options title={t('gen.count')} values={COUNTS} value={s.count} label={(v) => t('gen.countN', v)} onPick={(count) => set({ count })} />
    </>
  )
}

function VideoOptions({ node, s, set }: { node: NodeOf<'video'>; s: VideoSettings; set: Setter<VideoSettings> }) {
  const [min, max] = modelOf(node.data.model)?.durations ?? [5, 15]
  const frame = s.mode !== 'text' && upstream(node.id).some((n) => n.type === 'image' && currentOutput(n))
  const ratios = s.mode === 'image' || s.mode === 'frames'
    ? [AUTO_RATIO]
    : frame || s.mode === 'long' ? [AUTO_RATIO, ...VIDEO_RATIOS] : VIDEO_RATIOS
  return (
    <>
      <Options title={t('gen.ratio')} values={ratios} value={s.ratio} label={ratioLabel} onPick={(ratio) => set({ ratio })} grid />
      <Options title={t('gen.speed')} values={['fast', 'standard']} value={s.quality} label={quality} onPick={(quality) => set({ quality })} />
      {s.mode === 'long' && <Options title={t('gen.resolution')} values={LONG_RESOLUTIONS} value={s.resolution} label={(v) => v.toUpperCase()} onPick={(resolution) => set({ resolution })} />}
      {s.mode === 'long'
        ? (
          <>
            <OptionSlider
              title={t('gen.videoDuration')}
              min={LONG_RANGE.min}
              max={LONG_RANGE.max}
              step={1}
              value={Math.min(LONG_RANGE.max, Math.max(LONG_RANGE.min, s.duration))}
              unit="s"
              onChange={(duration) => set({ duration })}
            />
            <small className="cr-long-note">{t('long.note')}</small>
          </>
        )
        : <OptionSlider title={t('gen.videoDuration')} min={min} max={max} step={1} value={Math.min(max, Math.max(min, s.duration))} unit="s" onChange={(duration) => set({ duration })} />}
      {s.mode !== 'long' && <Options title={t('gen.count')} values={COUNTS} value={s.count} label={(v) => t('gen.videoCountN', v)} onPick={(count) => set({ count })} />}
    </>
  )
}

function AudioOptions({ node, s, set }: { node: NodeOf<'audio'>; s: AudioSettings; set: Setter<AudioSettings> }) {
  if (SPEECH_MODELS.includes(node.data.model)) {
    const fx = !missingIn(VOICE_FX).length
    return (
      <>
        {fx && <h3 className="cr-set-group">{t('vfx.basic')}</h3>}
        <OptionSlider title={t('gen.speechSpeed')} min={0.5} max={2} step={0.01} value={s.speed ?? 1} unit="x" onChange={(speed) => set({ speed })} />
        {!missingIn(PITCH).length && <OptionSlider title={t('tone.pitch')} min={-12} max={12} step={1} value={s.pitch ?? 0} unit={t('tone.semitones')} onChange={(pitch) => set({ pitch })} />}
        <OptionSlider title={t('pav.volume')} min={0.1} max={10} step={0.1} value={s.volume ?? 1} unit="x" onChange={(volume) => set({ volume })} />
        {CLONE_MODELS.includes(node.data.model) && (
          <OptionSlider
            title={t('tone.stability')}
            min={0}
            max={100}
            step={5}
            value={Math.round((s.stability ?? 0.5) * 100)}
            unit="%"
            onChange={(v) => set({ stability: v / 100 })}
          />
        )}
        {fx && <VoiceEffects s={s} set={set} />}
      </>
    )
  }
  return (
    <>
      {node.data.model === 'stable-audio'
        ? <Options title={t('gen.duration')} values={SFX_DURATIONS} value={s.duration} label={(v) => `${v}s`} onPick={(duration) => set({ duration })} />
        : (
          <Options
            title={t('pav.musicLength')}
            values={AUDIO_DURATIONS}
            value={s.duration}
            label={(v) => (v < 60 ? t('pav.seconds', v) : t('long.minutes', v / 60))}
            onPick={(duration) => set({ duration })}
          />
        )}
      {node.data.model === 'ace-step' && (
        <section>
          <h4>{t('gen.lyrics')}</h4>
          <textarea className="cr-gen-lyrics" value={s.lyrics ?? ''} placeholder={t('gen.lyricsPlaceholder')} onChange={(e) => set({ lyrics: e.target.value })} />
        </section>
      )}
    </>
  )
}

function SceneOptions({ s, set }: { s: ImageSettings; set: Setter<ImageSettings> }) {
  return (
    <>
      <Options title={t('gen.resolution')} values={RESOLUTIONS} value={s.resolution} label={(v) => v} onPick={(resolution) => set({ resolution })} />
      <Options title={t('gen.ratio')} values={[s.ratio]} value={s.ratio} label={(v) => v} onPick={() => {}} grid />
    </>
  )
}

export function SettingsPicker({ node }: { node: NodeOf<MediaKind> }) {
  const patch = useReel((s) => s.patch)
  useReel((s) => s.edges)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const set = (part: Partial<Settings>) => patch(node.id, { settings: { ...node.data.settings, ...part }, ...(node.data.outputs.length ? {} : { aspect: undefined }) })
  const Icon = node.type === 'audio' ? IconClock : IconFrame
  return (
    <>
      <button ref={ref} className={`cr-gen-pick${open ? ' is-open' : ''}`} onClick={() => setOpen(!open)}>
        <Icon />{summary(node)}<IconChevron />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-settings">
        {node.type === 'image' && (node.data.op?.type === 'scene'
          ? <SceneOptions s={node.data.settings} set={set} />
          : <ImageOptions node={node} s={node.data.settings} set={set} />)}
        {node.type === 'video' && <VideoOptions node={node} s={node.data.settings} set={set} />}
        {node.type === 'audio' && <AudioOptions node={node} s={node.data.settings} set={set} />}
      </Popover>
    </>
  )
}
