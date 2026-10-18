import { annotated } from '../platform/comfy/api'
import { probe } from '../timeline/sources'
import type { I2V } from './workflows'

const TALK = 'Single continuous shot with no cuts. The subject from the first frame keeps the same look and setting and speaks the audio, lip-synced.'

export async function withTalking({ graph: g, id }: I2V, audio: string, [min, max]: [number, number]) {
  const duration = Math.min(max, Math.max(min, Math.ceil((await probe(audio)).duration)))
  Object.assign(g, {
    ta: { class_type: 'LoadAudio', inputs: { audio: annotated(audio) } },
    tb: { class_type: 'TrimAudioDuration', inputs: { audio: ['ta', 0], start_index: 0, duration } },
    tg: { class_type: 'MiniMaxH3AddGuide', inputs: { positive: [id.prompt, 0], vae: [id.vae, 0], audio_vae: [id.audioVae, 0], latent: [id.prompt, 1], audio: ['tb', 0], frame_idx: 0 } },
  })
  g[id.prompt].inputs.prompt = [g[id.prompt].inputs.prompt, TALK].filter(Boolean).join('\n')
  g[id.seconds].inputs.value = duration
  g[id.guider].inputs.conditioning = ['tg', 0]
  g[id.video].inputs.audio = ['tb', 0]
}
