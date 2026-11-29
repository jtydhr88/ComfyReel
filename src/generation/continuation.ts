import { annotated, loadNamed, type PromptGraph } from '../platform/comfy/api'
import type { Built } from './ops'
import { seed } from './workflows'

export const FPS = 24
export const OVERLAP = 22

export const alignFrames = (frames: number) => {
  let n = Math.max(5, Math.round(frames))
  while (n % 17 !== 5) n++
  return n
}

const CONTINUE = 'The video opens on the guide frames, the last moment of the previous take, and carries on from there in one continuous shot: '
  + 'the same people, look, place, light and camera, the motion keeps going without a cut or a jump.'

export interface Continue {
  prompt: string
  width: number
  height: number
  frames: number
  turbo: boolean
  first?: string
  last?: string
  refs?: string[]
  prefix?: string
  tail?: { video: string; from: number; sound: boolean }
  audio?: { src: string; start: number }
}

const IDS = ['prompt', 'seconds', 'seed', 'turbo', 'guider', 'audioVae', 'video', 'save'] as const

export async function takeGraph(c: Continue): Promise<Built> {
  const refs = c.first ? [] : c.refs ?? []
  const { graph: g, id } = await loadNamed(refs.length ? 'r2v-minimax-h3.api.json' : 'i2v-minimax-h3.api.json', ...IDS)
  const cond = g[id.prompt].inputs
  const vae = (cond.vae as [string, number])[0]
  const loader = Object.keys(g).find((k) => g[k].class_type === 'LoadImage')
  if (loader && c.first) g[loader].inputs.image = annotated(c.first)
  else if (loader) {
    delete g[loader]
    delete cond.first_frame
  }
  if (c.last && !refs.length) {
    g.lf = { class_type: 'LoadImage', inputs: { image: annotated(c.last) } }
    cond.last_frame = ['lf', 0]
  }
  refs.forEach((src, i) => {
    g[`ri${i}`] = { class_type: 'LoadImage', inputs: { image: annotated(src) } }
    cond[`ref_images.ref_image_${i}`] = [`ri${i}`, 0]
  })
  const named = refs.length ? `${refs.map((_, i) => `<Picture ${i + 1}>`).join(', ')} show who and what is in the video; keep them exactly. ` : ''
  Object.assign(cond, { prompt: [c.tail ? CONTINUE : '', named + c.prompt].filter(Boolean).join('\n'), width: c.width, height: c.height })
  g[id.seconds].inputs.value = c.frames / FPS
  g[id.seed].inputs.noise_seed = seed()
  g[id.turbo].inputs.value = c.turbo
  let positive: [string, number] = [id.prompt, 0]
  if (c.tail) {
    g.tv = {
      class_type: 'VHS_LoadVideo',
      inputs: { video: annotated(c.tail.video), force_rate: FPS, custom_width: 0, custom_height: 0, frame_load_cap: OVERLAP, skip_first_frames: c.tail.from, select_every_nth: 1 },
    }
    g.tg = {
      class_type: 'MiniMaxH3AddGuide',
      inputs: { positive, latent: [id.prompt, 1], vae: [vae, 0], image: ['tv', 0], frame_idx: 0, ...(c.tail.sound && !c.audio ? { audio_vae: [id.audioVae, 0], audio: ['tv', 2] } : {}) },
    }
    positive = ['tg', 0]
  }
  if (c.audio) {
    g.sa = { class_type: 'LoadAudio', inputs: { audio: annotated(c.audio.src) } }
    g.sb = { class_type: 'TrimAudioDuration', inputs: { audio: ['sa', 0], start_index: c.audio.start, duration: c.frames / FPS } }
    g.sg = { class_type: 'MiniMaxH3AddGuide', inputs: { positive, latent: [id.prompt, 1], audio_vae: [id.audioVae, 0], audio: ['sb', 0], frame_idx: 0 } }
    positive = ['sg', 0]
    g[id.video].inputs.audio = ['sb', 0]
  }
  g[id.guider].inputs.conditioning = positive
  g[id.save].inputs.filename_prefix = c.prefix ?? 'comfyreel/take'
  return { graph: g, result: id.save }
}

export interface Part { file: string; skip: number; frames: number }

export function joinGraph(parts: Part[], width: number, height: number, sound?: { src: string; duration: number }): Built {
  let at = 0
  const video = parts.map((p) => {
    const item = { src: annotated(p.file), start: at / FPS, duration: p.frames / FPS, offset: p.skip / FPS, ...(sound ? { muted: true } : {}) }
    at += p.frames
    return item
  })
  const audio = sound ? [{ src: annotated(sound.src), start: 0, duration: Math.min(sound.duration, at / FPS), offset: 0 }] : []
  const timeline = { width, height, fps: FPS, duration: at / FPS, video, audio }
  const graph: PromptGraph = { j: { class_type: 'ComfyReelTimeline', inputs: { timeline: JSON.stringify(timeline), filename_prefix: 'comfyreel/long' } } }
  return { graph, result: 'j', runOn: 'local' }
}
