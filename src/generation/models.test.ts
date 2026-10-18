import { describe, expect, it } from 'vitest'

import { AUTO_RATIO, modelOf, modelsFor, ratioOf, textVoice, VOICES } from './models'
import { defaultSettings } from './settings'

describe('textVoice', () => {
  it('picks a voice by script', () => {
    expect(textVoice('こんにちは')).toBe('jf_alpha')
    expect(textVoice('你好')).toBe('zf_xiaoxiao')
    expect(textVoice('hello')).toBe('af_heart')
  })

  it('prefers Japanese when kana and kanji mix', () => {
    expect(textVoice('日本語です')).toBe('jf_alpha')
  })

  it('always returns a known Kokoro voice', () => {
    for (const text of ['', 'abc', '中文', 'カタカナ']) expect(VOICES).toContain(textVoice(text))
  })
})

describe('ratioOf', () => {
  it('parses w:h ratios and treats auto as 16:9', () => {
    expect(ratioOf('16:9')).toBeCloseTo(16 / 9)
    expect(ratioOf('9:16')).toBeCloseTo(9 / 16)
    expect(ratioOf(AUTO_RATIO)).toBeCloseTo(16 / 9)
  })
})

describe('models', () => {
  it('lists models per kind with workflow graphs', () => {
    for (const kind of ['image', 'video', 'audio'] as const) {
      expect(modelsFor(kind).length).toBeGreaterThan(0)
      for (const m of modelsFor(kind)) expect(m.kind).toBe(kind)
    }
    expect(modelOf('z-image-turbo')?.graphs).toEqual(['z-image-turbo-t2i.api.json'])
  })

  it('gives each kind sensible default settings', () => {
    expect(defaultSettings('image')).toMatchObject({ resolution: '2K', count: 1 })
    expect(defaultSettings('video').duration).toBe(5)
    expect(VOICES).toContain(defaultSettings('audio').voice)
  })
})
