import { annotated, type PromptGraph } from '../platform/comfy/api'
import { queuePrompt, waitForText } from '../platform/comfy/queue'
import { fill } from '../platform/prompt'
import { lang } from '../platform/i18n'
import { forInterface } from '../platform/simplified'
import { videoSource } from '../generation/ops'
import transcribePrompt from '../agent/prompts/transcribe.md?raw'

const STT_MODEL = 'gemma4_e4b_it_fp8_scaled.safetensors'
export const STT_PROMPT = fill(transcribePrompt)

/** The words spoken on an audio output of `source`, written down by Gemma on ComfyUI; empty when nobody speaks. */
async function transcribe(source: PromptGraph, audio: [string, number]): Promise<string> {
  const id = await queuePrompt({
    ...source,
    s2: { class_type: 'CLIPLoader', inputs: { clip_name: STT_MODEL, type: 'stable_diffusion' } },
    s3: { class_type: 'TextGenerate', inputs: { clip: ['s2', 0], prompt: STT_PROMPT, max_length: 1024, sampling_mode: 'off', audio } },
    s4: { class_type: 'PreviewAny', inputs: { source: ['s3', 0] } },
  })
  // the speech model writes Chinese in Traditional characters at times: the Chinese interface shows Simplified
  return forInterface((await waitForText(id, 's4')).trim(), lang)
}

export const transcribeAudio = (src: string) => transcribe({ s1: { class_type: 'LoadAudio', inputs: { audio: annotated(src) } } }, ['s1', 0])

export const transcribeVideo = (src: string) => transcribe(videoSource(src), ['v2', 1])
