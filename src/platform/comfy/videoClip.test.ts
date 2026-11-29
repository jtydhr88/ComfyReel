import { describe, expect, it } from 'vitest'

import type { PromptGraph } from './api'
import { loadClip } from './videoClip'

const FILE = '/view?filename=a.mp4&type=input'

describe('loadClip', () => {
  it('reads a whole clip with its sound and frame rate', () => {
    const g: PromptGraph = {}
    expect(loadClip(g, 'v', FILE)).toEqual({ frames: ['vc', 0], audio: ['vc', 1], fps: ['vc', 2] })
    expect(g.v).toEqual({ class_type: 'LoadVideo', inputs: { file: 'a.mp4 [input]' } })
    expect(Object.keys(g)).toEqual(['v', 'vc'])
  })

  it('cuts frames of the clip by frame number', () => {
    const g: PromptGraph = {}
    expect(loadClip(g, 'v', FILE, { from: 30, count: 1 }).frames).toEqual(['vc', 0])
    expect(g.vw).toEqual({ class_type: 'VideoTemporalCrop', inputs: { video: ['v', 0], start_frame: 30, length: 1 } })
    expect(g.vc.inputs.video).toEqual(['vw', 0])
  })

  it('reads frames at another rate, counted at that rate, and keeps exactly the frames asked for', () => {
    const g: PromptGraph = {}
    const clip = loadClip(g, 'v', FILE, { from: 48, count: 22, rate: 24 })
    expect(g.vw.inputs).toMatchObject({ start_time: 2, duration: 22 / 24 })
    expect(g.vr).toEqual({ class_type: 'ComfyReelFrameRate', inputs: { images: ['vc', 0], fps: ['vc', 2], rate: 24 } })
    expect(g.vn.inputs).toEqual({ image: ['vr', 0], batch_index: 0, length: 22 })
    expect(clip).toEqual({ frames: ['vn', 0], audio: ['vc', 1], fps: 24 })
  })

  it('reads a whole clip at another rate and size', () => {
    const g: PromptGraph = {}
    const clip = loadClip(g, 'v', FILE, { rate: 24, size: [640, 360] })
    expect(g.vw).toBeUndefined()
    expect(g.vs.inputs).toEqual({ image: ['vr', 0], upscale_method: 'lanczos', width: 640, height: 360, crop: 'center' })
    expect(clip.frames).toEqual(['vs', 0])
  })
})
