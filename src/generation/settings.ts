import type { Attachment } from './attachment'
import type { Lens } from './lens'
import type { Kind, VideoMode } from './models'
import { lang } from '../platform/i18n'

interface Framed {
  ratio: string
  quality: string
  resolution: string
  count: number
}

export interface ImageSettings extends Framed {
  background?: string
  lens?: Lens
  seed?: number
  steps?: number
  size?: [number, number]
}

export interface VideoSettings extends Framed {
  duration: number
  mode?: VideoMode
  cameras?: string[]
  effect?: string
  attachment?: Attachment
}

export interface SpeechSettings {
  voice?: string
  voiceRef?: string
  speed?: number
  emotion?: string
  intensity?: number
  pitch?: number
  volume?: number
  stability?: number
  modify?: [number, number, number]
  soundEffect?: string
}

interface MusicSettings {
  duration: number
  lyrics?: string
}

export type AudioSettings = SpeechSettings & MusicSettings

interface ScriptSettings {
  ratio: string
  preset?: string
}

interface LayoutSettings {
  ratio: string
}

interface StyleSettings {
  style?: string
}

type NoSettings = Record<never, never>

export interface SettingsOf {
  text: NoSettings
  image: ImageSettings
  video: VideoSettings
  audio: AudioSettings
  script: ScriptSettings
  group: LayoutSettings
  director3d: LayoutSettings
  memo: NoSettings
  style: StyleSettings
}

export type Settings = SettingsOf[Kind]

const DEFAULTS: { [K in Kind]: () => SettingsOf[K] } = {
  text: () => ({}),
  image: () => ({ ratio: '16:9', quality: 'standard', resolution: '2K', count: 1 }),
  video: () => ({ ratio: '16:9', quality: 'standard', resolution: '1K', count: 1, duration: 5 }),
  audio: () => ({ duration: 30, voice: lang === 'zh' ? 'zf_xiaoxiao' : 'af_heart' }),
  script: () => ({ ratio: '16:9' }),
  group: () => ({ ratio: '16:9' }),
  director3d: () => ({ ratio: '16:9' }),
  memo: () => ({}),
  style: () => ({}),
}

export const defaultSettings = <K extends Kind>(kind: K): SettingsOf[K] => DEFAULTS[kind]()

const FRAMED = ['ratio', 'quality', 'resolution', 'count'] as const

export const REQUIRED: { [K in Kind]: readonly (keyof SettingsOf[K])[] } = {
  text: [],
  image: FRAMED,
  video: [...FRAMED, 'duration'],
  audio: ['duration'],
  script: ['ratio'],
  group: ['ratio'],
  director3d: ['ratio'],
  memo: [],
  style: [],
}

const SPEECH = ['voice', 'voiceRef', 'speed', 'emotion', 'intensity', 'pitch', 'volume', 'stability', 'modify', 'soundEffect'] as const

export const SETTING_KEYS: { [K in Kind]: readonly (keyof SettingsOf[K])[] } = {
  text: [],
  image: [...FRAMED, 'background', 'lens', 'seed', 'steps', 'size'],
  video: [...FRAMED, 'duration', 'mode', 'cameras', 'effect', 'attachment'],
  audio: [...SPEECH, 'duration', 'lyrics'],
  script: ['ratio', 'preset'],
  group: ['ratio'],
  director3d: ['ratio'],
  memo: [],
  style: ['style'],
}
