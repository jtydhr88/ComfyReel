import { useState } from 'react'

import { useBot } from '../bot'
import { annotated, uploadFile } from '../../platform/comfy/api'
import { queuePrompt, waitForText } from '../../platform/comfy/queue'
import { t } from '../../platform/i18n'
import { fill } from '../../platform/prompt'
import transcribePrompt from '../prompts/transcribe.md?raw'
import { IconCheck, IconClose, IconMic } from '../../ui/icons'
import { useMic } from '../../ui/useMic'
import '../../styles/agent.css'

const STT_MODEL = 'gemma4_e4b_it_fp8_scaled.safetensors'
export const STT_PROMPT = fill(transcribePrompt)
const MIN_MS = 800

async function transcribe(blob: Blob, name: string): Promise<string> {
  const src = await uploadFile(blob, name)
  const id = await queuePrompt({
    s1: { class_type: 'LoadAudio', inputs: { audio: annotated(src) } },
    s2: { class_type: 'CLIPLoader', inputs: { clip_name: STT_MODEL, type: 'stable_diffusion' } },
    s3: { class_type: 'TextGenerate', inputs: { clip: ['s2', 0], prompt: STT_PROMPT, max_length: 1024, sampling_mode: 'off', audio: ['s1', 0] } },
    s4: { class_type: 'PreviewAny', inputs: { source: ['s3', 0] } },
  })
  return (await waitForText(id, 's4')).trim()
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

export function VoiceInput({ onError }: { onError: (message: string) => void }) {
  const [transcribing, setTranscribing] = useState(false)
  const mic = useMic((blob, ms) => {
    if (ms < MIN_MS) return onError(t('agent.voice.tooShort'))
    setTranscribing(true)
    transcribe(blob, `voice-${Date.now()}.webm`).then((text) => {
      if (!text) return onError(t('agent.voice.empty'))
      const draft = useBot.getState().draft
      useBot.setState({ draft: draft ? `${draft} ${text}` : text })
    }, (e) => onError(`${t('agent.voice.failed')} (${e instanceof Error ? e.message : String(e)})`)).finally(() => setTranscribing(false))
  })
  const start = async () => {
    onError('')
    const error = await mic.start()
    if (error) onError(t(error === 'unsupported' ? 'agent.voice.unsupported' : 'agent.voice.denied'))
  }
  if (transcribing) return <span className="cr-voice is-busy"><span className="cr-spinner cr-spinner-xs" />{t('agent.voice.transcribing')}</span>
  if (mic.recording) {
    return (
      <span className="cr-voice">
        <button title={t('agent.voice.cancel')} onClick={() => mic.stop(false)}><IconClose size={14} /></button>
        <i />{clock(mic.elapsed)}
        <button className="is-confirm" title={t('agent.voice.confirm')} onClick={() => mic.stop(true)}><IconCheck size={14} /></button>
      </span>
    )
  }
  return <button className="cr-gen-icon" title={t('agent.voice.start')} aria-label={t('agent.voice.start')} onClick={() => void start()}><IconMic /></button>
}
