import { describe, expect, it } from 'vitest'

import { canvas, media, node } from '../__tests__/graph'
import { inputsBySlot, slotIssue } from './aiModes'

const clip = (i: number) => node('video', { outputs: [media(`c${i}.mp4`)] }, i)
const sound = (model: string, i: number) => node('audio', { model, outputs: [media(`a${i}.mp3`)] }, 10 + i)

describe('AI edit inputs', () => {
  it('counts only music for a trailer, not speech or sound effects', () => {
    const edit = canvas(node('video'), [clip(1), clip(2), clip(3), sound('ace-step', 1), sound('kokoro', 2), sound('stable-audio', 3)])
    expect(slotIssue(edit, 'trailer')).toBe('')
    const music = inputsBySlot(edit, 'trailer').find((x) => x.slot.key === 'music')!
    expect(music.nodes.map((n) => n.data.model)).toEqual(['ace-step'])
  })

  it('still allows one music track only', () => {
    const edit = canvas(node('video'), [clip(1), clip(2), clip(3), sound('ace-step', 1), sound('ace-step', 2)])
    expect(slotIssue(edit, 'trailer')).toBe('aiEdit.tooMany')
  })
})
