import { t } from '../platform/i18n'
import type { VideoMode } from './models'
export interface MediaCounts { images: number; videos: number; audios: number }

type Media = keyof MediaCounts

const IMAGE_MAX = 9
const CLIP_MAX = 3
const EDIT_IMAGE_MAX = 4

const LABEL: Record<Media, string> = { images: 'image', videos: 'video', audios: 'audio' }

const RANGES: Partial<Record<VideoMode, [Media, number, number]>> = {
  image: ['images', 1, 1],
  frames: ['images', 1, 2],
  imageRef: ['images', 1, IMAGE_MAX],
  videoRef: ['videos', 1, CLIP_MAX],
  videoEdit: ['videos', 1, 1],
  audioRef: ['audios', 1, CLIP_MAX],
}

function need(label: string, range: string, count: number): string {
  return count ? t('gen.modeMismatch', t(`gen.media.${label}`), count, range) : t('gen.modeNeed', t(`gen.media.${label}`), range)
}

export function modeBlocked(mode: VideoMode, counts: MediaCounts): string | null {
  const { images, videos, audios } = counts
  const media = images + videos + audios
  if (mode === 'text') return media ? t('gen.modeHasMedia') : null
  if (mode === 'reference') {
    if (!images && !videos) return need('any', `1~${IMAGE_MAX}`, 0)
    if (images > IMAGE_MAX) return need('image', `0~${IMAGE_MAX}`, images)
    if (videos > CLIP_MAX) return need('video', `0~${CLIP_MAX}`, videos)
    return audios > CLIP_MAX ? need('audio', `0~${CLIP_MAX}`, audios) : null
  }
  if (mode === 'long') return null
  if (mode === 'talking') return images === 1 && audios === 1 ? null : t('vm.talkingNeed')
  const [list, min, max] = RANGES[mode]!
  const count = counts[list]
  if (count < min || count > max) return need(LABEL[list], min === max ? `${max}` : `${min}~${max}`, count)
  if (mode === 'videoEdit' && images > EDIT_IMAGE_MAX) return t('vm.imagesWithVideo', EDIT_IMAGE_MAX, images)
  return null
}

export function modeIgnored(mode: VideoMode, counts: MediaCounts): string | null {
  const own = mode === 'talking' ? 'images' : RANGES[mode]?.[0]
  if (!own) return null
  const used = mode === 'videoEdit' ? ['videos', 'images'] : [own]
  const ignored = (['images', 'videos'] as const).filter((m) => counts[m] && !used.includes(m))
  return ignored.length ? t('vm.ignored', ignored.map((m) => t(`gen.media.${LABEL[m]}`)).join(t('vm.and'))) : null
}

const FALLBACK: VideoMode[] = ['image', 'frames', 'imageRef', 'videoRef', 'videoEdit', 'audioRef', 'talking']

function bestMode(counts: MediaCounts): VideoMode {
  const { images, videos, audios } = counts
  if (!images && !videos && !audios) return 'text'
  const open = (mode: VideoMode) => !modeBlocked(mode, counts)
  if (images && videos) return open('reference') ? 'reference' : 'videoEdit'
  const clip = videos ? (['videoRef', 'videoEdit'] as const).find(open) : undefined
  if (clip) return clip
  if (open('reference')) return 'reference'
  return FALLBACK.find(open) ?? 'text'
}

export function effectiveMode(mode: VideoMode | undefined, counts: MediaCounts): VideoMode {
  return mode && !modeBlocked(mode, counts) ? mode : bestMode(counts)
}
