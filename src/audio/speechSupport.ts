import { create } from 'zustand'

import { call } from '../platform/comfy/api'
import { cloneModel, HAN, installed, KANA } from '../generation/models'
import { loadBuiltinVoices, type Voice } from '../library/library'

type Lang = 'zh' | 'ja'

/**
 * Which languages Kokoro reads properly on this ComfyUI. Its Chinese and Japanese voices need misaki's G2P; comfyui-kokoro hands every
 * language to espeak instead, and the zf_xiaoxiao line came out unintelligible (Whisper large-v3 heard nothing in it).
 */
export const useKokoroReads = create<Partial<Record<Lang, boolean>> & { known: boolean }>(() => ({ known: false }))

let asked: Promise<void> | null = null

export function checkKokoro(): Promise<void> {
  asked ??= call<{ kokoro: Record<Lang, boolean> }>('/comfyreel/speech-support')
    .then((r) => useKokoroReads.setState({ ...r?.kokoro, known: true }))
    .catch(() => { asked = null })
  return asked
}

export const speechLang = (text: string): Lang | null => (KANA.test(text) ? 'ja' : HAN.test(text) ? 'zh' : null)

/**
 * Which model reads a language that a speech model cannot: the one place for this. IndexTTS 2 turns Japanese into gibberish while
 * CosyVoice 3 reads the same line correctly. Kokoro's Chinese and Japanese depend on this ComfyUI (see useKokoroReads and kokoroStandIn).
 */
const READS_INSTEAD: Record<string, Partial<Record<Lang, string>>> = {
  'index-tts': { ja: 'cosyvoice' },
}

/** The installed model that reads this text in place of `model`, or null when `model` reads it itself. */
export function readsInstead(model: string, text: string): string | null {
  const lang = speechLang(text)
  const other = lang ? READS_INSTEAD[model]?.[lang] : undefined
  return other && installed(other) ? other : null
}

/** Whether Kokoro would mumble this text here: Chinese or Japanese without the phonemiser its voices were trained on. */
export function kokoroMumbles(text: string): boolean {
  const lang = speechLang(text)
  return !!lang && useKokoroReads.getState()[lang] !== true
}

/** The built-in designed voice that speaks this language in place of a Kokoro speaker (zm_ and jm_ speakers are male). */
export const standInVoice = (voices: Voice[], lang: Lang, speaker = ''): Voice | undefined => {
  const gender = /^.m_/.test(speaker) ? 'male' : 'female'
  const builtin = voices.filter((v) => v.builtin && v.lang === lang)
  return builtin.find((v) => v.gender === gender) ?? builtin[0]
}

/**
 * What speaks a Kokoro line in Chinese or Japanese that Kokoro cannot read here: the installed clone model (IndexTTS 2 or CosyVoice 3)
 * with a built-in designed voice of that language. Null when Kokoro reads the text, or nothing better is installed.
 */
export async function kokoroStandIn(text: string, speaker?: string): Promise<{ model: string; reference: string } | null> {
  await checkKokoro()
  const lang = speechLang(text)
  if (!lang || !kokoroMumbles(text)) return null
  const model = cloneModel()
  if (!installed(model)) return null
  const voice = standInVoice(await loadBuiltinVoices(), lang, speaker)
  return voice ? { model, reference: voice.audio } : null
}
