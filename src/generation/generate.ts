import { attachedPrompt } from './attachment'
import { shotListFrom } from '../tools/video/breakdown'
import { camerasDeferred, stripCameras, withCameras } from './cameraPresets'
import { annotated, loadNamed } from '../platform/comfy/api'
import { lensPrompt } from './lens'
import { ask, WRITER_SYSTEM } from '../platform/llm'
import { resolveMarks } from './marks'
import { materialOf, withLora } from './materials'
import { imageDims } from '../platform/media'
import { AUTO_RATIO, CLONE_MODELS, HAN, KANA, missingIn, modelOf, ratioOf, VOICES, type VideoMode } from './models'
import type { SpeechSettings } from './settings'
import type { Built } from './ops'
import { finishImage } from './finish'
import { opGraph, opMissing } from '../tools/ops'
import { scriptSystem } from '../script/script'
import { imageSize, videoSize } from './size'
import { COSYVOICE, cosyInstruct, fillerTags, indexTemperature, SPEECH_GRAPHS, withEffects, withPitch, withVolume } from '../audio/speech'
import { currentOutput, isEdit, isKind, upstream, type NodeOf, type ReelNode } from '../canvas/store'
import { nodeStyle } from './styleNode'
import { VACE } from '../tools/video/subjectVace'
import { withTalking } from './talking'
import { withControl } from '../tools/video/videoOps'
import { videoEditGraph } from './videoModeGraphs'
import { effectiveMode } from './videoModes'
import { editGraph, i2vGraph, t2iGraph } from './workflows'

const seed = (fixed?: number) => (fixed !== undefined && fixed >= 0 ? fixed : Math.floor(Math.random() * 2 ** 31))

const STEPS: Record<string, Record<string, number>> = { 'qwen-image-2.1': { low: 12, standard: 25, high: 40, ultra: 50, max: 60 } }

export const tunable = (model: string) => model in STEPS

const VIDEO_AREAS: Record<string, number> = { '480p': 854 * 480, '720p': 1280 * 720, '1080p': 1920 * 1080 }

export interface Inputs { prompt: string; images: string[]; videos: string[]; audios: string[]; names: Record<'image' | 'video' | 'audio', string[]>; control?: string }

export function gatherInputs(node: ReelNode): Inputs {
  const ups = upstream(node.id)
  const texts = ups.filter((n) => n.type === 'text').map((n) => n.data.text.trim()).filter(Boolean)
  const withOutput = (kind: string) => ups.filter((n) => n.type === kind && currentOutput(n))
  const isControl = (n: ReelNode) => node.type === 'video' && !node.data.op && n.data.op?.type === 'motion'
  const control = withOutput('video').find(isControl)
  const [images, videos, audios] = [withOutput('image'), withOutput('video').filter((n) => !isControl(n)), withOutput('audio')]
  const style = node.type === 'image' ? nodeStyle(node)?.prompt ?? '' : ''
  return {
    prompt: [...texts, resolveMarks(node, images).trim(), style && `Style: ${style}.`].filter(Boolean).join('\n'),
    images: images.map((n) => currentOutput(n)!),
    videos: videos.map((n) => currentOutput(n)!),
    audios: audios.map((n) => currentOutput(n)!),
    names: { image: images.map((n) => n.data.name), video: videos.map((n) => n.data.name), audio: audios.map((n) => n.data.name) },
    ...(control ? { control: currentOutput(control)! } : {}),
  }
}

export function resolveMentions(prompt: string, names: Inputs['names'], format: Record<'image' | 'video' | 'audio', (i: number) => string>): string {
  const all = (Object.keys(names) as ('image' | 'video' | 'audio')[]).flatMap((kind) => names[kind].map((name, i) => [name, format[kind](i)] as const))
  return all.sort((a, b) => b[0].length - a[0].length).reduce((text, [name, ref]) => text.split(`@${name}`).join(ref), prompt)
}

function plain(inputs: Inputs): Inputs {
  const { names } = inputs
  return { ...inputs, prompt: resolveMentions(inputs.prompt, names, { image: (i) => names.image[i], video: (i) => names.video[i], audio: (i) => names.audio[i] }) }
}

const QWEN_REFS ={ image: (i: number) => `image ${i + 1}`, video: (i: number) => `video ${i + 1}`, audio: (i: number) => `audio ${i + 1}` }
const H3_REFS = { image: (i: number) => `<Picture ${i + 1}>`, video: (i: number) => `<Video ${i + 1}>`, audio: (i: number) => `<Audio ${i + 1}>` }

const KEEP_BACKGROUND = 'Keep the original background unchanged.'

async function imageGraph(node: NodeOf<'image'>, inputs: Inputs): Promise<Built> {
  const { model, settings } = node.data
  if (settings.background === 'keep' && inputs.images.length) inputs = { ...inputs, prompt: `${inputs.prompt}\n${KEEP_BACKGROUND}` }
  if (settings.lens?.on) inputs = { ...inputs, prompt: `${inputs.prompt}\n${lensPrompt(settings.lens)}` }
  const [width, height] = imageSize(settings)
  if (model === 'z-image-turbo') {
    const { graph: g, id } = await loadNamed('z-image-turbo-t2i.api.json', 'prompt', 'latent', 'sampler', 'save')
    g[id.prompt].inputs.text = plain(inputs).prompt
    Object.assign(g[id.latent].inputs, { width, height, batch_size: settings.count })
    Object.assign(g[id.sampler].inputs, { seed: seed(settings.seed), ...(settings.steps ? { steps: settings.steps } : {}) })
    return { graph: g, result: id.save }
  }
  const steps = settings.steps ?? STEPS[model][settings.quality] ?? STEPS[model].standard
  const [image, ...refs] = inputs.images
  const { graph, result, id } = image
    ? await editGraph(image, resolveMentions(inputs.prompt, inputs.names, QWEN_REFS), refs, [width, height], settings.count)
    : await t2iGraph(inputs.prompt, [width, height], settings.count)
  Object.assign(graph[id.sampler].inputs, { seed: seed(settings.seed), steps })
  return { graph, result }
}

export const REF_GRAPH = 'r2v-minimax-h3.api.json'

const MAX_REF_IMAGES = 9
const MAX_REF_CLIPS = 3

async function referenceGraph(inputs: Inputs, width: number, height: number, duration: number, turbo: boolean): Promise<Built> {
  const { graph: g, id } = await loadNamed(REF_GRAPH, 'prompt', 'seconds', 'seed', 'turbo', 'save')
  const cond = g[id.prompt].inputs
  const tags: string[] = []
  inputs.images.slice(0, MAX_REF_IMAGES).forEach((src, i) => {
    g[`ri${i}`] = { class_type: 'LoadImage', inputs: { image: annotated(src) } }
    cond[`ref_images.ref_image_${i}`] = [`ri${i}`, 0]
    tags.push(`<Picture ${i + 1}>`)
  })
  inputs.videos.slice(0, MAX_REF_CLIPS).forEach((src, i) => {
    g[`rv${i}`] = { class_type: 'LoadVideo', inputs: { file: annotated(src) } }
    g[`rc${i}`] = { class_type: 'GetVideoComponents', inputs: { video: [`rv${i}`, 0] } }
    cond[`ref_videos.ref_video_${i}`] = [`rc${i}`, 0]
    cond[`ref_video_audios.ref_video_audio_${i}`] = [`rc${i}`, 1]
    tags.push(`<Video ${i + 1}>`)
  })
  inputs.audios.slice(0, MAX_REF_CLIPS).forEach((src, i) => {
    g[`ra${i}`] = { class_type: 'LoadAudio', inputs: { audio: annotated(src) } }
    cond[`ref_audios.ref_audio_${i}`] = [`ra${i}`, 0]
    tags.push(`<Audio ${i + 1}>`)
  })
  const text = resolveMentions(inputs.prompt, inputs.names, H3_REFS)
  const prompt = tags.length && !/<(Picture|Video|Audio) \d+>/.test(text) ? `${text}\nReferences: ${tags.join(', ')}.` : text
  Object.assign(cond, { prompt, width, height })
  g[id.seconds].inputs.value = duration
  g[id.seed].inputs.noise_seed = seed()
  g[id.turbo].inputs.value = turbo
  return { graph: g, result: id.save }
}

async function videoGraph(node: NodeOf<'video'>, inputs: Inputs): Promise<Built> {
  const { settings } = node.data
  const mode = effectiveMode(settings.mode, { images: inputs.images.length, videos: inputs.videos.length, audios: inputs.audios.length })
  const auto = (settings.ratio === AUTO_RATIO || mode === 'image' || mode === 'frames') && inputs.images.length > 0 && mode !== 'text'
  const [width, height] = videoSize(auto ? await imageDims(inputs.images[0]).then(([w, h]) => w / h) : ratioOf(settings.ratio), VIDEO_AREAS[settings.resolution])
  const turbo = settings.quality === 'fast'
  const [min, max] = modelOf(node.data.model)?.durations ?? [5, 15]
  const duration = Math.min(max, Math.max(min, settings.duration))
  const [first, last = null] = mode === 'text' ? [] : inputs.images
  const effect = materialOf(settings.effect)?.prompt
  inputs = { ...inputs, prompt: camerasDeferred(mode) ? stripCameras(inputs.prompt) : await withCameras(inputs.prompt, settings.cameras ?? []) }
  if (settings.attachment) inputs = { ...inputs, prompt: await attachedPrompt(inputs.prompt, settings.attachment) }
  if (effect) inputs = { ...inputs, prompt: `${inputs.prompt}\nEffect: ${effect}.` }
  if (mode === 'reference') return referenceGraph(inputs, width, height, duration, turbo)
  if (mode === 'imageRef') return referenceGraph({ ...inputs, videos: [], audios: [] }, width, height, duration, turbo)
  if (mode === 'videoRef') return referenceGraph({ ...inputs, images: [], audios: [] }, width, height, duration, turbo)
  if (mode === 'audioRef') return referenceGraph({ ...inputs, images: [], videos: [] }, width, height, duration, turbo)
  inputs = plain(inputs)
  if (mode === 'videoEdit') return videoEditGraph(inputs.videos[0], inputs.prompt, inputs.images)
  if (!first) {
    const { graph: g, id } = await loadNamed('t2v-minimax-h3.api.json', 'prompt', 'seconds', 'seed', 'turbo', 'save')
    Object.assign(g[id.prompt].inputs, { prompt: inputs.prompt, width, height })
    g[id.seconds].inputs.value = duration
    g[id.seed].inputs.noise_seed = seed()
    g[id.turbo].inputs.value = turbo
    return { graph: g, result: id.save }
  }
  const built = await i2vGraph(first, mode === 'frames' ? last : null, inputs.prompt, [width, height], duration, turbo)
  if (mode === 'talking') await withTalking(built, inputs.audios[0], [min, max])
  return { graph: built.graph, result: built.result }
}

const PAUSE = /<#([\d.]+)#>/g

export const EMOTIONS = ['Happy', 'Angry', 'Sad', 'Fear', 'Hate', 'Low', 'Surprise', 'Neutral']

const INDEX_TTS_SAMPLING = { do_sample: true, temperature: 0.8, top_p: 0.9, top_k: 30, num_beams: 3, repetition_penalty: 10, length_penalty: 0, max_mel_tokens: 1815, max_tokens_per_sentence: 120 }

const kokoroLang = (text: string, voice: string) => (KANA.test(text) ? 'Japanese' : HAN.test(text) ? 'Mandarin Chinese' : voice.startsWith('b') ? 'English (British)' : 'English')

const speechText = (inputs: Inputs, pause: string, tags = false) => resolveMentions(
  fillerTags(inputs.prompt.replace(PAUSE, pause), tags),
  inputs.names,
  { image: () => '', video: () => '', audio: () => '' },
).replace(/[ \t]{2,}/g, ' ').trim()

export const voiceReference = (node: NodeOf<'audio'>, inputs: Inputs) => inputs.audios[0] ?? node.data.settings.voiceRef

export async function speechGraph(model: string, text: string, settings: SpeechSettings, reference?: string): Promise<Built> {
  const built = await voiceGraph(model, text, settings, reference)
  withPitch(built.graph, built.result, settings.pitch ?? 0)
  withEffects(built.graph, built.result, settings.modify, settings.soundEffect)
  withVolume(built.graph, built.result, settings.volume ?? 1)
  return built
}

async function voiceGraph(model: string, text: string, settings: SpeechSettings, reference?: string): Promise<Built> {
  if (model === 'cosyvoice') {
    const g = structuredClone(SPEECH_GRAPHS[COSYVOICE])
    g.c1.inputs.audio = annotated(reference!)
    Object.assign(g.c3.inputs, { text, speed: settings.speed ?? 1, seed: seed() })
    const instruct = cosyInstruct(settings)
    if (instruct) g.c3 = { class_type: 'FL_CosyVoice3_Instruct2', inputs: { ...g.c3.inputs, instruct_text: instruct } }
    return { graph: g, result: 'c4' }
  }
  if (model === 'index-tts') {
    const { graph: g, id } = await loadNamed('voice-clone-indextts.api.json', 'voice', 'prompt', 'save')
    g[id.voice].inputs.audio = annotated(reference!)
    Object.assign(g[id.prompt].inputs, { text, seed: seed() })
    if ((settings.speed ?? 1) !== 1 || settings.stability !== undefined) {
      const sampling = { ...INDEX_TTS_SAMPLING, speech_speed: settings.speed ?? 1, ...(settings.stability !== undefined && { temperature: indexTemperature(settings.stability) }) }
      g[id.prompt] = { ...g[id.prompt], class_type: 'easy indexTTSGenerate', inputs: { ...g[id.prompt].inputs, ...sampling } }
    }
    if (settings.emotion) {
      const weights = Object.fromEntries(EMOTIONS.map((e) => [e, e === settings.emotion ? settings.intensity ?? 0.8 : 0]))
      g.emotion = { class_type: 'easy indexTTSEmotionVector', inputs: { reference_audio: [id.voice, 0], voice_name: '', use_random: false, ...weights } }
      g[id.prompt].inputs.emotions = ['emotion', 0]
    }
    return { graph: g, result: id.save }
  }
  const { graph: g, id } = await loadNamed('speech-kokoro.api.json', 'voice', 'prompt', 'save')
  const voice = settings.voice ?? VOICES[0]
  g[id.voice].inputs.speaker_name = voice
  Object.assign(g[id.prompt].inputs, { text, speed: settings.speed ?? 1, lang: kokoroLang(text, voice) })
  return { graph: g, result: id.save }
}

async function audioGraph(node: NodeOf<'audio'>, inputs: Inputs): Promise<Built> {
  const { model, settings } = node.data
  if (model === 'index-tts') return speechGraph(model, speechText(inputs, ' -$1s- '), settings, voiceReference(node, inputs))
  if (model === 'cosyvoice') return speechGraph(model, speechText(inputs, '… ', true), settings, voiceReference(node, inputs))
  if (model === 'kokoro') return speechGraph(model, speechText(inputs, '… '), settings)
  inputs = plain(inputs)
  if (model === 'stable-audio') {
    const { graph: g, id } = await loadNamed('sfx-stable-audio.api.json', 'prompt', 'latent', 'sampler', 'save')
    g[id.prompt].inputs.text = inputs.prompt
    g[id.latent].inputs.seconds = Math.min(settings.duration, 47)
    g[id.sampler].inputs.seed = seed()
    return { graph: g, result: id.save }
  }
  const { graph: g, id } = await loadNamed('music-ace-step.api.json', 'prompt', 'latent', 'sampler', 'save')
  g[id.prompt].inputs.tags = inputs.prompt
  g[id.prompt].inputs.lyrics = settings.lyrics ?? ''
  g[id.latent].inputs.seconds = settings.duration
  g[id.sampler].inputs.seed = seed()
  return { graph: g, result: id.save }
}

export function writes(node: ReelNode): boolean {
  return (node.type === 'text' || node.type === 'script') && !node.data.op
}

export function write(node: ReelNode): Promise<string> {
  const inputs = gatherInputs(node)
  if (node.type === 'script' && inputs.videos.length) return shotListFrom(inputs.videos[0], scriptSystem(node.data.settings.preset), plain(inputs).prompt)
  if (node.type !== 'script') return ask(plain(inputs).prompt, WRITER_SYSTEM, inputs.images)
  const cast = upstream(node.id)
    .filter((n): n is NodeOf<'image'> => isKind(n, 'image') && !!currentOutput(n))
    .flatMap((n, i) => (n.data.subject ? [`image ${i + 1} shows ${n.data.subject.kind} "${n.data.name}"`] : []))
  const note = cast.length ? `\n\nReference images: ${cast.join('; ')}. Use these exact names in the script.` : ''
  return ask(plain(inputs).prompt + note, scriptSystem(node.data.settings.preset), inputs.images)
}

export function buildGraph(node: ReelNode): Promise<Built> {
  const inputs = gatherInputs(node)
  if (node.data.op) return opGraph(node.data.op, inputs, node.data.prompt.trim(), node)
  if (node.type === 'video') return videoGraph(node, inputs).then((built) => (inputs.control ? withControl(built, inputs.control) : built))
  if (node.type === 'audio') return audioGraph(node, inputs)
  const image = node as NodeOf<'image'>
  const finish = (built: Built) => finishImage({ ...built, graph: withLora(built.graph, nodeStyle(image), image.data.model) }, image.data.settings)
  return imageGraph(image, inputs.images.length ? inputs : plain(inputs)).then(finish)
}

export function inputKey(node: ReelNode): string {
  const { model, settings, op } = node.data
  const timeline = isEdit(node) ? node.data.timeline : undefined
  const { prompt, images, videos, audios, control } = gatherInputs(node)
  return JSON.stringify([{ prompt, images, videos, audios, control },model, settings, op, timeline?.clips, timeline?.texts, timeline?.subtitles])
}

export function graphFor(node: ReelNode, model = node.data.model): string {
  const graphs = modelOf(model)?.graphs
  if (!graphs || node.data.op) return ''
  const { images, videos, audios } = gatherInputs(node)
  if (node.type === 'image') return graphs[Math.min(graphs.length - 1, images.length ? 1 : 0)]
  if (node.type !== 'video') return graphs[0]
  return modeGraph(effectiveMode(node.data.settings.mode, { images: images.length, videos: videos.length, audios: audios.length }), graphs)
}

export function modeGraph(mode: VideoMode, graphs: string[]): string {
  if (mode === 'videoEdit') return VACE
  return ['reference', 'imageRef', 'videoRef', 'audioRef'].includes(mode) ? REF_GRAPH : graphs[mode === 'text' ? 0 : 1]
}

export const notInstalled = (node: ReelNode, model = node.data.model) => missingIn(graphFor(node, model))

export type Need = 'prompt' | 'image' | 'promptOrImage' | 'media' | 'promptOrMedia'

export function missingInput(node: ReelNode): Need | null {
  const inputs = gatherInputs(node)
  const own = node.type === 'video' && camerasDeferred(node.data.settings.mode) ? stripCameras(node.data.prompt) : node.data.prompt.trim()
  const typed = !!own || upstream(node.id).some((n) => n.type === 'text' && n.data.text.trim())
  const media = inputs.images.length + inputs.videos.length + inputs.audios.length > 0
  const { op } = node.data
  if (node.type === 'script') return typed || inputs.videos.length ? null : 'prompt'
  if (node.type === 'text') return typed ? null : 'prompt'
  if (op) return opMissing(op, inputs, typed)
  if (node.type === 'video') return typed || media ? null : 'promptOrMedia'
  if (node.type === 'image') return typed || inputs.images.length ? null : 'promptOrMedia'
  if (node.type === 'audio' && CLONE_MODELS.includes(node.data.model) && !voiceReference(node, inputs)) return 'media'
  return typed ? null : 'prompt'
}

export function canGenerate(node: ReelNode): boolean {
  if (node.type === 'group' || node.type === 'memo' || node.type === 'style' || notInstalled(node).length) return false
  return !missingInput(node)
}
