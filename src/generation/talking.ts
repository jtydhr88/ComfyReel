import { annotated } from '../platform/comfy/api'
import { probe } from '../timeline/sources'
import { FPS } from './continuation'
import type { I2V } from './workflows'

export const TALK ='Single continuous shot with no cuts. The subject from the first frame keeps the same look and setting and speaks the audio, lip-synced.'

/**
 * The clip is as long as the voice: H3 runs the frames the voice needs, rounded up to its frame grid, and the picture is cut back to
 * the voice's last frame so both streams end together. A voice longer than the model's longest clip is cut to it.
 */
export async function withTalking({ graph: g, id }: I2V, audio: string, [, max]: [number, number]) {
  const frames = Math.max(1, Math.round(Math.min(max, (await probe(audio)).duration) * FPS))
  const duration = frames / FPS
  Object.assign(g, {
    ta: { class_type: 'LoadAudio', inputs: { audio: annotated(audio) } },
    tb: { class_type: 'TrimAudioDuration', inputs: { audio: ['ta', 0], start_index: 0, duration } },
    tg: { class_type: 'MiniMaxH3AddGuide', inputs: { positive: [id.prompt, 0], vae: [id.vae, 0], audio_vae: [id.audioVae, 0], latent: [id.prompt, 1], audio: ['tb', 0], frame_idx: 0 } },
    tc: { class_type: 'ImageFromBatch', inputs: { image: g[id.video].inputs.images, batch_index: 0, length: frames } },
  })
  g[id.prompt].inputs.prompt = [g[id.prompt].inputs.prompt, TALK].filter(Boolean).join('\n')
  g[id.seconds].inputs.value = duration
  g[id.guider].inputs.conditioning = ['tg', 0]
  Object.assign(g[id.video].inputs, { images: ['tc', 0], audio: ['tb', 0] })
}
