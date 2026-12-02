import { describe, expect, it } from 'vitest'

import { GAIT_PERIOD } from './gait'
import { motionLength } from './motion'

describe('motion clip length', () => {
  it('is one stride for the generated walk and run, and the take length for an unreadable motion capture falls back to a second', async () => {
    expect(await motionLength({ id: 'm', motion: 'walk', start: 0, end: 1 })).toBe(GAIT_PERIOD)
    expect(await motionLength({ id: 'm', motion: 'run', start: 0, end: 1 })).toBeCloseTo(GAIT_PERIOD / 1.55)
    expect(await motionLength({ id: 'm', motion: 'mocap', source: '/missing.glb', start: 0, end: 1 })).toBe(1)
  })
})
