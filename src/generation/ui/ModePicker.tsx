import { useEffect, useRef, useState } from 'react'

import { gatherInputs, modeGraph } from '../generate'
import { t } from '../../platform/i18n'
import { LONG_RANGE, longSettings } from '../longVideo'
import { AUTO_RATIO, missingIn, modelOf, VIDEO_MODES, type VideoMode } from '../models'
import { defaultSettings } from '../settings'
import { useReel, type NodeOf } from '../../canvas/store'
import { effectiveMode, modeBlocked, modeIgnored } from '../videoModes'
import { IconChevron, IconImage, IconMic } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { IconModeEdit, IconModeFrames, IconModeImages, IconModeRef, IconModeTalk, IconModeText, IconModeVideo } from './icons'
import { IconLong } from './LongVideo'
import '../../styles/generation.css'

const MENU: VideoMode[] = ['text', 'reference', ...VIDEO_MODES.filter((m) => m !== 'text' && m !== 'reference' && m !== 'audioRef')]

const ICONS: Record<VideoMode, typeof IconImage> = {
  text: IconModeText,
  reference: IconModeRef,
  image: IconImage,
  frames: IconModeFrames,
  imageRef: IconModeImages,
  videoRef: IconModeVideo,
  videoEdit: IconModeEdit,
  audioRef: IconMic,
  talking: IconModeTalk,
  long: IconLong,
}

export function ModePicker({ node }: { node: NodeOf<'video'> }) {
  const patch = useReel((s) => s.patch)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { images, videos, audios } = gatherInputs(node)
  const counts = { images: images.length, videos: videos.length, audios: audios.length }
  const s = node.data.settings
  const mode = effectiveMode(s.mode, counts)
  const pick = (next: VideoMode) => {
    const ratio = next === 'text' ? (s.ratio === AUTO_RATIO ? '16:9' : s.ratio) : next === s.mode ? s.ratio : AUTO_RATIO
    const entering = next === 'long' && s.mode !== 'long'
    const leaving = next !== 'long' && s.mode === 'long'
    const base = defaultSettings('video')
    const duration = entering ? LONG_RANGE.default : leaving ? base.duration : s.duration
    patch(node.id, { settings: { ...s, mode: next, ratio, duration, ...(entering ? { count: 1, resolution: longSettings.resolution } : leaving ? { resolution: base.resolution } : {}) } })
  }
  useEffect(() => { if (mode !== s.mode && (s.mode || !node.data.outputs.length)) pick(mode) }, [mode, s.mode])
  const Icon = ICONS[mode]
  const graphs = modelOf(node.data.model)?.graphs ?? []
  const warning = modeIgnored(mode, counts)
  return (
    <>
      <button ref={ref} className={`cr-gen-pick${open ? ' is-open' : ''}`} title={warning ?? ''} onClick={() => setOpen(!open)}>
        <Icon />{t(`gen.mode.${mode}`)}{warning && <i className="cr-mode-warn">!</i>}<IconChevron />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-mode-menu">
        <div className="cr-mode-title">{t('gen.modeTitle')}</div>
        {MENU.map((m) => {
          const missing = missingIn(modeGraph(m, graphs))
          const blocked = missing.length ? t('models.notInstalled', missing[0]) : modeBlocked(m, counts)
          const ignored = !blocked && modeIgnored(m, counts)
          const ItemIcon = ICONS[m]
          return (
            <button key={m} className={m === mode ? 'is-active' : ''} disabled={!!blocked} title={blocked || ignored || ''} onClick={() => { pick(m); setOpen(false) }}>
              <ItemIcon />{t(`gen.mode.${m}`)}{ignored && <i className="cr-mode-warn">!</i>}
            </button>
          )
        })}
      </Popover>
    </>
  )
}
