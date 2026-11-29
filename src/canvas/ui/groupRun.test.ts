import { describe, expect, it } from 'vitest'

import { media, node } from '../../__tests__/graph'
import { regenerates, runModeOf } from './groupRun'

const group = (scriptRef: string) => node('group', { scriptRef })

describe('regenerates', () => {
  it('reads Run group for a new batch group', () => {
    const mode = runModeOf(group('s-1:shots@abc'))
    expect(mode).toBe('shots')
    expect(regenerates(mode, [node('image'), node('image')])).toBe(false)
  })

  it('reads Regenerate once a member has a result', () => {
    expect(regenerates('videos', [node('video'), node('video', { outputs: [media('a.mp4')] })])).toBe(true)
  })

  it('keeps Run group for a plain group with results', () => {
    expect(regenerates('run', [node('image', { outputs: [media('a.png')] })])).toBe(false)
  })
})
