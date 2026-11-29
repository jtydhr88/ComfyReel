import { describe, expect, it, vi } from 'vitest'

import type { Voice } from '../library/library'
import { kokoroMumbles, standInVoice, useKokoroReads } from './speechSupport'

const voice = (id: string, lang: string, gender: string): Voice => ({ id, name: id, audio: `/${id}.mp3`, lang, gender, builtin: true, designed: true })
const VOICES = [voice('narrator', 'zh', 'male'), voice('storyteller', 'zh', 'female'), voice('cheer', 'ja', 'female'), voice('anchor', 'en', 'female')]

describe('Kokoro in Chinese and Japanese', () => {
  it('mumbles them unless this ComfyUI has their phonemiser', () => {
    useKokoroReads.setState({ known: true, zh: false, ja: false })
    expect(kokoroMumbles('早上好，欢迎来到向阳花店。')).toBe(true)
    expect(kokoroMumbles('おはようございます')).toBe(true)
    expect(kokoroMumbles('Good morning')).toBe(false)
    useKokoroReads.setState({ zh: true })
    expect(kokoroMumbles('早上好')).toBe(false)
  })

  it('stands in with a built-in voice of the language and the speaker gender', () => {
    expect(standInVoice(VOICES, 'zh', 'zf_xiaoxiao')?.id).toBe('storyteller')
    expect(standInVoice(VOICES, 'zh', 'zm_yunxi')?.id).toBe('narrator')
    expect(standInVoice(VOICES, 'ja', 'jm_kumo')?.id).toBe('cheer')
  })
})

describe('readsInstead', () => {
  it('hands Japanese on IndexTTS 2 to CosyVoice 3 when it is installed, and nothing else', async () => {
    const models = await import('../generation/models')
    const spy = vi.spyOn(models, 'installed').mockReturnValue(true)
    const { readsInstead } = await import('./speechSupport')
    expect(readsInstead('index-tts', 'おはようございます')).toBe('cosyvoice')
    expect(readsInstead('index-tts', '早上好')).toBeNull()
    expect(readsInstead('cosyvoice', 'おはようございます')).toBeNull()
    spy.mockReturnValue(false)
    expect(readsInstead('index-tts', 'おはようございます')).toBeNull()
    spy.mockRestore()
  })
})
