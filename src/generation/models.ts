import { api, loadModelPaths, loadWorkflow, modelPath, type PromptGraph } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { SFX, SFX_MODELS, STEM_MODELS, STEMS } from '../audio/sfx'
import { COSYVOICE, SPEECH_GRAPHS } from '../audio/speech'
import { VACE, VACE_MODELS } from '../tools/video/subjectVace'

export type Kind = 'text' | 'image' | 'video' | 'audio' | 'group' | 'script' | 'director3d' | 'memo' | 'style'

export type MediaKind = 'image' | 'video' | 'audio'

export interface ModelDef {
  id: string
  kind: Kind
  label: string
  desc: string
  eta: number
  graphs: string[]
  refs?: Partial<Record<'image' | 'video' | 'audio', number>>
  loras?: RegExp
  durations?: [number, number]
  dir?: { name: string; files: string[] }
}

export const MODELS: ModelDef[] = [
  {
    id: 'qwen-image-2.1',
    kind: 'image',
    label: 'Qwen Image 2.1',
    desc: t('models.qwen21'),
    eta: 40,
    graphs: ['qwen-image-2.1-t2i.api.json', 'edit-qwen-image-2.1.api.json'],
    refs: { image: 9 },
    loras: /qwen/i,
  },
  { id: 'z-image-turbo', kind: 'image', label: 'Z-Image Turbo', desc: t('models.zImage'), eta: 10, graphs: ['z-image-turbo-t2i.api.json'], loras: /z[-_ ]?image/i },
  {
    id: 'minimax-h3',
    kind: 'video',
    label: 'MiniMax H3',
    desc: t('models.h3'),
    eta: 120,
    graphs: ['t2v-minimax-h3.api.json', 'i2v-minimax-h3.api.json', 'r2v-minimax-h3.api.json'],
    refs: { image: 9, video: 3, audio: 3 },
    durations: [5, 15],
  },
  { id: 'ace-step', kind: 'audio', label: 'ACE-Step', desc: t('models.aceStep'), eta: 40, graphs: ['music-ace-step.api.json'] },
  { id: 'stable-audio', kind: 'audio', label: 'Stable Audio Open', desc: t('models.stableAudio'), eta: 20, graphs: ['sfx-stable-audio.api.json'] },
  { id: 'kokoro', kind: 'audio', label: 'Kokoro', desc: t('models.kokoro'), eta: 5, graphs: ['speech-kokoro.api.json'] },
  {
    id: 'index-tts',
    kind: 'audio',
    label: 'IndexTTS 2',
    desc: t('models.indexTts'),
    eta: 30,
    graphs: ['voice-clone-indextts.api.json'],
    refs: { audio: 1 },
    dir: {
      name: 'IndexTTS-2',
      files: [
        'bpe.model',
        'config.yaml',
        'feat1.pt',
        'feat2.pt',
        'gpt.pth',
        's2mel.pth',
        'wav2vec2bert_stats.pt',
        'qwen0.6bemo4-merge',
        'campplus_cn_common.bin',
        'semantic_codec',
        'w2v-bert-2.0',
        'bigvgan',
      ],
    },
  },
  { id: 'cosyvoice', kind: 'audio', label: 'CosyVoice 3', desc: t('models.cosyvoice'), eta: 20, graphs: [COSYVOICE], refs: { audio: 1 } },
]

export const modelOf = (id: string) => MODELS.find((m) => m.id === id)

export const loraBase = (file: string) => MODELS.find((m) => m.kind === 'image' && m.loras?.test(file))?.id

const MODEL_FILE = /\.(safetensors|sft|ckpt|pt|pth|bin|gguf)$/

let missing: Record<string, string[]> | null = null

const choices = (spec: unknown): unknown[] => (Array.isArray(spec) ? (Array.isArray(spec[0]) ? spec[0] : spec[1]?.options ?? []) : [])

async function classInfo(name: string): Promise<{ input: Record<string, Record<string, unknown>> } | undefined> {
  const res = await api(`/object_info/${encodeURIComponent(name)}`)
  return res.ok ? (await res.json())[name] : undefined
}

function unmet(graph: PromptGraph, info: Record<string, Awaited<ReturnType<typeof classInfo>>>): string[] {
  return [...new Set(Object.values(graph).flatMap(({ class_type, inputs }) => {
    const def = info[class_type]
    if (!def) return [class_type]
    const specs = { ...def.input.required, ...def.input.optional }
    return Object.entries(inputs).flatMap(([k, v]) => (typeof v === 'string' && MODEL_FILE.test(v) && !choices(specs[k]).includes(modelPath(v)) ? [v] : []))
  }))]
}

export async function loadModels() {
  await loadModelPaths()
  const inline: Record<string, PromptGraph> = { [VACE]: VACE_MODELS, [SFX]: SFX_MODELS, [STEMS]: STEM_MODELS, ...SPEECH_GRAPHS }
  const names = [...new Set([...MODELS.flatMap((m) => m.graphs), ...Object.keys(inline)])]
  const graphs = await Promise.all(names.map((name) => inline[name] ?? loadWorkflow(name)))
  const classes = [...new Set(graphs.flatMap((g) => Object.values(g).map((n) => n.class_type)))]
  const info = Object.fromEntries(await Promise.all(classes.map(async (c) => [c, await classInfo(c)] as const)))
  const found = Object.fromEntries(names.map((name, i) => [name, unmet(graphs[i], info)]))
  await Promise.all(MODELS.map(async ({ dir, graphs: [graph] }) => {
    if (!dir) return
    const res = await fetch(`/comfyreel/model-dir/${encodeURIComponent(dir.name)}`)
    if (!res.ok) return
    const have: string[] = await res.json()
    found[graph].push(...dir.files.filter((f) => !have.includes(f)).map((f) => `${dir.name}/${f}`))
  }))
  missing = found
}

export const missingIn = (graph: string) => missing?.[graph] ?? []

function notInstalled(graph: string): string | undefined {
  const [miss] = missingIn(graph)
  return miss && t('models.notInstalled', miss)
}

export const sfxMissing = () => notInstalled(SFX)

export const stemMissing = () => notInstalled(STEMS)

const missingFor = (id: string) => missingIn(modelOf(id)?.graphs[0] ?? '')

const installed = (id: string) => !missingFor(id).length

export const cloneModel = (saved?: string) => (saved && CLONE_MODELS.includes(saved) && installed(saved) ? saved : installed('index-tts') ? 'index-tts' : 'cosyvoice')

export function modelsFor(kind: Kind): ModelDef[] {
  const all = MODELS.filter((m) => m.kind === kind)
  const ok = all.filter((m) => !missingFor(m.id).length)
  return ok.length ? ok : all
}

export const STYLES: Record<string, string> = {
  cinematic: 'cinematic film still, anamorphic lens, dramatic lighting, film grain',
  realistic: 'photorealistic, natural light, sharp focus, high detail',
  anime: 'Japanese anime style, cel shading, clean line art',
  ghibli: 'hand-painted animation style, soft watercolor backgrounds, warm palette',
  pixar: '3D animated feature film style, soft global illumination, expressive characters',
  ink: 'Chinese ink wash painting, flowing brush strokes, rice paper texture',
  watercolor: 'delicate watercolor illustration, soft bleeding edges',
  noir: 'black and white film noir, hard shadows, high contrast',
  cyberpunk: 'cyberpunk, neon lights, rain-soaked streets, magenta and cyan',
  wuxia: 'wuxia epic, misty mountains, flowing robes, cinematic',
  vintage: 'vintage 1970s film photo, faded colors, light leaks',
  clay: 'claymation stop-motion style, handmade clay textures',
}

export const VIDEO_MODES = ['text', 'image', 'frames', 'imageRef', 'videoRef', 'videoEdit', 'audioRef', 'talking', 'reference', 'long'] as const
export type VideoMode = typeof VIDEO_MODES[number]

export const CAMERA_PROMPTS: Record<string, string> = {
  '': '',
  static: 'static locked-off camera',
  pushIn: 'slow push-in toward the subject',
  pullOut: 'slow pull-back revealing the scene',
  panLeft: 'camera pans left',
  panRight: 'camera pans right',
  tiltUp: 'camera tilts up',
  tiltDown: 'camera tilts down',
  orbit: 'camera orbits around the subject',
  tracking: 'tracking shot following the subject',
  crane: 'crane shot rising up over the scene',
  handheld: 'handheld camera with natural shake',
}

export const IMAGE_RATIOS = ['1:1', '1:2', '2:1', '9:16', '16:9', '3:4', '4:3', '3:2', '2:3', '5:4', '4:5', '21:9', '9:21']
export const VIDEO_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const AUTO_RATIO = 'auto'
export const QUALITIES = ['low', 'standard', 'high', 'ultra', 'max']
export const RESOLUTIONS = ['1K', '2K', '4K']
export const BACKGROUNDS = ['auto', 'keep', 'transparent']
export const COUNTS = [1, 2, 4]
export const VIDEO_DURATIONS = [5, 8, 10, 15]
export const AUDIO_DURATIONS = [30, 60, 120, 180, 240]
export const SFX_DURATIONS = [5, 10, 20, 30, 47]
export const VOICES = ['zf_xiaoxiao', 'zf_xiaobei', 'zf_xiaoyi', 'zm_yunxi', 'zm_yunjian', 'zm_yunyang', 'af_heart', 'af_bella', 'am_adam', 'am_michael', 'bf_emma', 'bm_george', 'jf_alpha', 'jm_kumo']
export const HAN = /[㐀-鿿]/
export const KANA = /[぀-ヿ]/
export const textVoice = (text: string) => (KANA.test(text) ? 'jf_alpha' : HAN.test(text) ? 'zf_xiaoxiao' : 'af_heart')
export const SPEECH_MODELS =['kokoro', 'index-tts', 'cosyvoice']
export const CLONE_MODELS = ['index-tts', 'cosyvoice']

export function ratioOf(ratio: string): number {
  if (ratio === AUTO_RATIO) return 16 / 9
  const [a, b] = ratio.split(':').map(Number)
  return a / b
}
