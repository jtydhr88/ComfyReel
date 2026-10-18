import { annotated, type PromptGraph } from '../../../platform/comfy/api'
import { SAM_AUDIO, STEM_MODEL } from '../../../audio/sfx'
import { t } from '../../../platform/i18n'
import { videoSource } from '../../../generation/ops'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps {
    separate: { type: 'separate'; stem: 'vocals' | 'instrumental' } | { type: 'separate'; stem: 'sfx' | 'residual'; sound: string }
  }
}

export default {
  type: 'separate',
  output: 'audio',
  needs: 'media',
  build(op, inputs) {
    const { stem } = op
    const graph: PromptGraph = inputs.audios[0]
      ? { a0: { class_type: 'LoadAudio', inputs: { audio: annotated(inputs.audios[0]) } } }
      : { ...videoSource(inputs.videos[0]) }
    const audio = graph.a0 ? ['a0', 0] : ['v2', 1]
    let out = ['s1', 3]
    if (op.stem === 'sfx' || op.stem === 'residual') {
      graph.s1 = { class_type: 'SAMAudioPipelineLoader', inputs: { model_name: SAM_AUDIO, attention_backend: 'pytorch' } }
      graph.s2 = {
        class_type: 'SAMAudioTextSeparator',
        inputs: {
          pipeline: ['s1', 0],
          audio,
          description: op.sound,
          predict_spans: false,
          seed: 0,
          inference_steps: 32,
          chunk_duration: 10,
          chunk_overlap: 1,
        },
      }
      out = ['s2', op.stem === 'sfx' ? 0 : 1]
    } else graph.s1 = { class_type: 'ComfyReelSeparate', inputs: { audio, model_name: STEM_MODEL } }
    if (stem === 'instrumental') {
      graph.s2 = { class_type: 'AudioMerge', inputs: { audio1: ['s1', 0], audio2: ['s1', 1], merge_method: 'add' } }
      graph.s3 = { class_type: 'AudioMerge', inputs: { audio1: ['s2', 0], audio2: ['s1', 2], merge_method: 'add' } }
      out = ['s3', 0]
    }
    graph.s9 = { class_type: 'SaveAudio', inputs: { audio: out, filename_prefix: `comfyreel/${stem}` } }
    return { graph, result: 's9' }
  },
  agent: {
    name: 'separate_audio',
    params: (p) => (p.stem === 'sfx' || p.stem === 'residual'
      ? { type: 'separate', stem: p.stem, sound: String(p.sound ?? '').toLowerCase() }
      : { type: 'separate', stem: p.stem === 'instrumental' ? 'instrumental' : 'vocals' }),
    label: (op) => ('sound' in op ? t(op.stem === 'sfx' ? 'sfx.name' : 'sfx.rest', op.sound) : undefined),
  },
} satisfies OpDef<'separate'>
