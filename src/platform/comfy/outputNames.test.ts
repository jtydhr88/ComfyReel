import { describe, expect, it } from 'vitest'

import { uniquePrefix, withUniqueOutputs } from './outputNames'
import type { PromptGraph } from './api'

describe('unique output names', () => {
  it('adds the job token to every save node, under comfyreel/', () => {
    const graph: PromptGraph = {
      1: { class_type: 'LoadImage', inputs: { image: 'a.png' } },
      2: { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'comfyreel/edit' } },
      3: { class_type: 'SaveGLB', inputs: { mesh: ['1', 0], filename_prefix: 'comfyreel/pano3d/p1' } },
      4: { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'cw' } },
      5: { class_type: 'PreviewImage', inputs: { images: ['1', 0] } },
    }
    const out = withUniqueOutputs(graph, '0123456789ab')
    expect([2, 3, 4].map((id) => out[id].inputs.filename_prefix)).toEqual(['comfyreel/edit_0123456789ab', 'comfyreel/pano3d/p1_0123456789ab', 'comfyreel/cw_0123456789ab'])
    expect(out[5]).toBe(graph[5])
    expect(graph[2].inputs.filename_prefix).toBe('comfyreel/edit')
  })

  it('gives each job its own token', () => {
    const graph: PromptGraph = { 1: { class_type: 'SaveAudio', inputs: { filename_prefix: 'comfyreel/audio' } } }
    const [a, b] = [withUniqueOutputs(graph), withUniqueOutputs(graph)].map((g) => String(g[1].inputs.filename_prefix))
    expect(a).toMatch(/^comfyreel\/audio_[0-9a-f]{12}$/)
    expect(a).not.toBe(b)
  })

  it('keeps the prefix inside the output folder', () => {
    expect(uniquePrefix('..\\..\\x/./y', 't')).toBe('comfyreel/x/y_t')
    expect(uniquePrefix('', 't')).toBe('comfyreel/output_t')
  })
})
