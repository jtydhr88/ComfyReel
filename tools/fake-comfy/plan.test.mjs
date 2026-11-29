import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { planOutputs } from './plan.mjs'
import { loadInfo } from './server.mjs'

const info = loadInfo()
const workflow = (name) => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'workflows', name), 'utf8'))
const files = (graph, probes) => planOutputs(graph, { info, probes }).plans.flatMap((p) => p.files ?? [])

test('text to image keeps the latent size and batch', () => {
  const graph = workflow('qwen-image-2.1-t2i.api.json')
  graph['5'].inputs = { width: 1664, height: 928, batch_size: 2 }
  const out = files(graph)
  assert.equal(out.length, 2)
  assert.deepEqual([out[0].kind, out[0].w, out[0].h, out[0].subfolder, out[0].name], ['image', 1664, 928, 'comfyreel', 'image'])
})

test('a unique job prefix names the file and is left out of the label', () => {
  const graph = workflow('qwen-image-2.1-t2i.api.json')
  graph['9'].inputs.filename_prefix = 'comfyreel/image_0123456789ab'
  const [out] = files(graph)
  assert.deepEqual([out.subfolder, out.name, out.label.kind], ['comfyreel', 'image_0123456789ab', 'comfyreel/image'])
})

test('H3 text to video follows the seconds primitive through the frame expression', () => {
  const graph = workflow('t2v-minimax-h3.api.json')
  graph['133'].inputs.value = 5
  const [video] = files(graph)
  assert.equal(video.kind, 'video')
  assert.equal(video.frames, 124)
  assert.equal(video.fps, 24)
  assert.equal(video.sound, true)
})

test('upscale multiplies the probed input size by the model factor', () => {
  const graph = workflow('upscale-ultrasharp-4x.api.json')
  const image = Object.values(graph).find((n) => n.class_type === 'LoadImage').inputs.image
  const [out] = files(graph, { [image]: { w: 300, h: 200, n: 1 } })
  assert.deepEqual([out.w, out.h], [1200, 800])
})

test('image batches add up their pictures', () => {
  const graph = workflow('qwen-image-2.1-t2i.api.json')
  graph.b = { class_type: 'ImageBatch', inputs: { image1: ['8', 0], image2: ['8', 0] } }
  graph.c = { class_type: 'ImageBatch', inputs: { image1: ['b', 0], image2: ['8', 0] } }
  graph['9'].inputs.images = ['c', 0]
  assert.equal(files(graph).length, 3)
})

test('layered decoding gives one transparent picture per layer', () => {
  const graph = workflow('layers-qwen-image-layered.api.json')
  const image = Object.values(graph).find((n) => n.class_type === 'LoadImage').inputs.image
  const out = files(graph, { [image]: { w: 640, h: 480, n: 1 } })
  assert.equal(out.length, 2)
  assert.equal(out[0].alpha, true)
})

test('music length comes from the latent seconds; detection boxes come back as text', () => {
  const [music] = files(workflow('music-ace-step.api.json'))
  assert.equal(music.kind, 'audio')
  assert.equal(music.seconds, 30)
  const boxes = planOutputs({
    d1: { class_type: 'LoadImage', inputs: { image: 'a.png [input]' } },
    d2: { class_type: 'UNETLoader', inputs: { unet_name: 'x.safetensors', weight_dtype: 'default' } },
    d3: { class_type: 'RTDETR_detect', inputs: { model: ['d2', 0], image: ['d1', 0], threshold: 0.5, class_name: 'person', max_detections: 8 } },
    d4: { class_type: 'PreviewAny', inputs: { source: ['d3', 0] } },
  }, { info, probes: { 'a.png [input]': { w: 1000, h: 500, n: 1 } } }).plans[0]
  assert.equal(JSON.parse(boxes.text)[0].length, 2)
})

test('a clip cut by frames and read at 24 fps keeps the asked frames and rate', () => {
  const clip = 'clip.mp4 [input]'
  const probes = { [clip]: { w: 840, h: 480, n: 120, fps: 30, seconds: 4, sound: true } }
  const graph = {
    v: { class_type: 'LoadVideo', inputs: { file: clip } },
    vw: { class_type: 'Video Slice', inputs: { video: ['v', 0], start_time: 1, duration: 2, strict_duration: false } },
    vc: { class_type: 'GetVideoComponents', inputs: { video: ['vw', 0] } },
    vr: { class_type: 'ComfyReelFrameRate', inputs: { images: ['vc', 0], fps: ['vc', 2], rate: 24 } },
    o1: { class_type: 'CreateVideo', inputs: { images: ['vr', 0], fps: 24, audio: ['vc', 1] } },
    o2: { class_type: 'SaveVideo', inputs: { video: ['o1', 0], filename_prefix: 'comfyreel/x', format: 'auto', codec: 'auto' } },
    t: { class_type: 'VideoTemporalCrop', inputs: { video: ['v', 0], start_frame: 100, length: 30 } },
    tc: { class_type: 'GetVideoComponents', inputs: { video: ['t', 0] } },
    tw: { class_type: 'ComfyReelSaveWebm', inputs: { images: ['tc', 0], fps: ['tc', 2], crf: 20, filename_prefix: 'comfyreel/y' } },
  }
  const [sliced, cut] = files(graph, probes)
  assert.deepEqual([sliced.frames, sliced.fps, sliced.sound], [48, 24, true])
  assert.deepEqual([cut.frames, cut.fps, cut.sound], [20, 30, false])
})
