import { useRef, useState } from 'react'

import { t } from '../../platform/i18n'
import type { Op } from '../../tools/ops'
import { useReel, type ReelNode } from '../../canvas/store'
import { IconCube, IconPerson } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { IconBadge, IconFace, IconFill, IconGrid, IconGrid9, IconLight, IconPanorama, IconPortrait, IconPreset, IconProduct, IconRewind, IconStoryboard } from './icons'

const PANORAMA = 'panorama'
const PRESET_2K = ['character_face_turnaround_3view']
const PRESET_RATIO = '16:9'

const GROUPS: [string, [string, typeof IconPreset][]][][] = [
  [
    ['story', [
      ['blocking_storyboard', IconStoryboard],
      ['storyboard', IconStoryboard],
      ['continuous_storyboard_grid_25', IconGrid9],
      ['story_beat_grid_4', IconGrid],
      ['frame_prediction_plus_3s', IconRewind],
      ['frame_prediction_minus_5s', IconRewind],
    ]],
    ['texture', [['portrait_texture_adjustment', IconPortrait], ['cinematic_lighting_correction', IconLight], ['scene_completion', IconFill]]],
  ],
  [
    ['space', [[PANORAMA, IconPanorama], ['multi_camera_grid_9', IconGrid9]]],
    ['sheet', [
      ['character_face_turnaround_3view', IconFace],
      ['character_setting_sheet', IconPerson],
      ['character_turnaround_3view', IconBadge],
      ['scene_setting_sheet', IconCube],
      ['product_setting_sheet', IconProduct],
    ]],
  ],
]

export const presetOf = (op?: Op) => (op?.type === 'scene' ? op.scene : op?.type === PANORAMA ? PANORAMA : null)

export const presetLabel = (key: string) => t(key === PANORAMA ? 'preset.panorama' : `scene.${key}`)

export function PresetPicker({ node }: { node: ReelNode }) {
  const patch = useReel((s) => s.patch)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const active = presetOf(node.data.op)
  const pick = (key: string) => {
    const settings = { ...node.data.settings, size: undefined, ...(key === PANORAMA ? { ratio: '2:1', resolution: '2K' } : { ratio: PRESET_RATIO, resolution: PRESET_2K.includes(key) ? '2K' : '4K' }) }
    patch(node.id, { op: key === PANORAMA ? { type: PANORAMA } : { type: 'scene', scene: key }, settings })
    setOpen(false)
  }
  return (
    <>
      <button ref={ref} className={`cr-gen-icon${open || active ? ' is-on' : ''}`} title={t('preset.title')} aria-label={t('preset.title')} onClick={() => setOpen(!open)}>
        <IconPreset />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} className="cr-preset-menu">
        {GROUPS.map((column, i) => (
          <div key={i} className="cr-preset-col">
            {column.map(([group, items]) => (
              <section key={group}>
                <h4>{t(`preset.group.${group}`)}</h4>
                {items.map(([key, Icon]) => (
                  <button key={key} className={key === active ? 'is-active' : ''} title={t(`preset.desc.${key}`)} onClick={() => pick(key)}>
                    <span className="cr-preset-icon"><Icon size={18} /></span>{presetLabel(key)}
                  </button>
                ))}
              </section>
            ))}
          </div>
        ))}
      </Popover>
    </>
  )
}
