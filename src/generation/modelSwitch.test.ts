import { beforeEach, describe, expect, it } from 'vitest'

import { node } from '../__tests__/graph'
import { useReel } from '../canvas/store'
import { AUDIO_STARTS, startAs } from './modelSwitch'
import { CLONE_MODELS } from './models'

beforeEach(() => useReel.setState({ nodes: [], edges: [] }))

describe('audio starters', () => {
  it('offer speech, music, sound effects and cloning, each on its own model', () => {
    const starts = Object.fromEntries(AUDIO_STARTS.map(([p, m]) => [p, m()]))
    expect(starts).toMatchObject({ speech: 'kokoro', music: 'ace-step', sfx: 'stable-audio' })
    expect(CLONE_MODELS).toContain(starts.clone)
  })

  it('switch a new audio node to the model of its purpose and select it', () => {
    const audio = node('audio', { model: 'kokoro' })
    useReel.setState({ nodes: [audio], edges: [] })
    startAs(audio, 'ace-step')
    const [after] = useReel.getState().nodes
    expect(after.data.model).toBe('ace-step')
    expect(after.selected).toBe(true)
  })
})
