import type { PromptGraph } from '../platform/comfy/api'
import type { SpeechSettings } from '../generation/settings'

export const VOICE_DESIGN = 'voice-design-voxcpm'

const design = (text: string, description: string, seed: number) => ({
  class_type: 'VoxCPM_TTS',
  inputs: { model_name: 'VoxCPM2', lora_name: 'None', voice_design: description, text, cfg: 2, steps: 10, normalize_text: true, seed, force_offload: false, dtype: 'auto', device: 'cuda' },
})

export const COSYVOICE = 'speech-cosyvoice'
export const PITCH = 'audio-pitch'
export const DENOISE = 'speech-denoise'
export const VOICE_FX = 'voice-effect'
export const SOUND_EFFECTS = ['none', 'spacious_echo', 'auditorium_echo', 'lofi_telephone', 'robotic']

const effect = (audio: unknown, [pitch, intensity, timbre]: [number, number, number], fx: string) => ({ class_type: 'ComfyReelVoiceEffect', inputs: { audio, pitch, intensity, timbre, effect: fx } })

const pitch = (audio: unknown, steps: number) => ({ class_type: 'AudioPitchMono', inputs: { audio, n_steps: steps, bins_per_octave: 12, n_fft: 1024, win_length: -1, hop_length: -1 } })

export const denoiseNodes = (audio: unknown): PromptGraph => ({
  dn1: { class_type: 'ComfyReelDenoise', inputs: { audio, model_name: 'MossFormer2_SE_48K.pt' } },
})

export const SPEECH_GRAPHS: Record<string, PromptGraph> = {
  [VOICE_DESIGN]: { d1: design('', '', 0) },
  [COSYVOICE]: {
    c1: { class_type: 'LoadAudio', inputs: { audio: '' } },
    c2: { class_type: 'FL_CosyVoice3_ModelLoader', inputs: { model_version: 'Fun-CosyVoice3-0.5B', download_source: 'HuggingFace', device: 'auto' } },
    c3: { class_type: 'FL_CosyVoice3_ZeroShot', inputs: { model: ['c2', 0], text: '', reference_audio: ['c1', 0], speed: 1, seed: 0, text_frontend: true } },
    c4: { class_type: 'SaveAudio', inputs: { audio: ['c3', 0], filename_prefix: 'comfyreel/voice' } },
  },
  [PITCH]: { p1: pitch(null, 0) },
  [VOICE_FX]: { fx1: effect(null, [0, 0, 0], 'none') },
  [DENOISE]: denoiseNodes(null),
}

export function withPitch(graph: PromptGraph, save: string, steps: number) {
  if (!steps) return
  graph.pitch = pitch(graph[save].inputs.audio, steps)
  graph[save].inputs.audio = ['pitch', 0]
}

export function withEffects(graph: PromptGraph, save: string, modify: [number, number, number] = [0, 0, 0], fx = 'none') {
  if (!modify.some(Boolean) && fx === 'none') return
  graph.fx = effect(graph[save].inputs.audio, modify, fx)
  graph[save].inputs.audio = ['fx', 0]
}

export function withVolume(graph: PromptGraph, save: string, volume: number) {
  const db = Math.round(20 * Math.log10(volume))
  if (!db) return
  graph.volume = { class_type: 'AudioAdjustVolume', inputs: { audio: graph[save].inputs.audio, volume: db } }
  graph[save].inputs.audio = ['volume', 0]
}

/** Generated sound effects come out far quieter than voices (about -33 to -41 dB against -18): they and music are brought to a set level. */
export const SFX_LEVEL_DB = -20
export const MUSIC_LEVEL_DB = -18

export function withLoudness(graph: PromptGraph, save: string, targetDb: number) {
  graph.loudness = { class_type: 'ComfyReelLoudness', inputs: { audio: graph[save].inputs.audio, target_db: targetDb, peak_db: -1 } }
  graph[save].inputs.audio = ['loudness', 0]
}

export const indexTemperature = (stability: number) => Math.round(120 - stability * 80) / 100

const MOODS: Record<string, string> = { Happy: '开心', Angry: '生气', Sad: '伤心', Fear: '害怕', Hate: '厌恶', Low: '低落', Surprise: '惊讶', Neutral: '平静' }

export function cosyInstruct({ emotion, intensity = 0.8, stability }: SpeechSettings): string {
  const mood = emotion ? `请用${intensity < 0.4 ? '略带' : intensity > 1 ? '非常' : ''}${MOODS[emotion]}的语气说。` : ''
  const steady = stability === undefined ? '' : stability >= 0.7 ? '语气平稳均匀。' : stability <= 0.3 ? '语气起伏丰富，富有表现力。' : ''
  return mood + steady
}

export const FILLERS: Record<string, string> = {
  laughs: '[laughter]',
  breath: '[breath]',
  pant: '[quick_breath]',
  sighs: '[sigh]',
  coughs: '[cough]',
  emm: '[mn]',
  hissing: '[hissing]',
  'lip-smacking': '[lipsmack]',
}

const FILLER = new RegExp(`\\((${Object.keys(FILLERS).join('|')})\\)`, 'g')

export const fillerTags = (text: string, tags: boolean) => text.replace(FILLER, (_, k: string) => (tags ? FILLERS[k] : ''))

export function designGraph(description: string, text: string, seeds: number[]): PromptGraph {
  return Object.fromEntries(seeds.flatMap((seed, i) => [
    [`g${i}`, design(text, description, seed)],
    [`s${i}`, { class_type: 'SaveAudio', inputs: { audio: [`g${i}`, 0], filename_prefix: 'comfyreel/voice-design' } }],
  ]))
}
