import { T } from '../lib/env.mjs'
import { byTitle, nodeOf, nodesOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { pickMode, pickModel, setting, typePrompt } from '../lib/gen.mjs'

test('Z-Image Turbo, 1:1, two pictures, transparent background, picked in the panel', async ({ reel, page }) => {
  await reel.start()
  const id = await reel.add('image', { prompt: 'x' })
  await reel.select(id)
  await typePrompt(page, `a paper lantern ${reel.tag}`)
  await pickModel(page, 'Z-Image Turbo')
  await setting(page, T('gen.ratio'), '1:1')
  await setting(page, T('gen.count'), T('gen.countN', 2))
  await setting(page, T('gen.background'), T('gen.background.transparent'))
  await page.keyboard.press('Escape')
  await reel.generate(id)
  const job = await waitJob(reel.tag)
  expect(JSON.stringify(job.prompt)).toContain('z_image_turbo')
  const latent = byTitle(job, '@latent').inputs
  expect(latent.width).toBe(latent.height)
  expect(latent.batch_size).toBe(2)
  expect(job.classes).toContain('RemoveBackground')
  const done = await reel.done(id)
  expect(done.outputs).toHaveLength(2)
})

test('image edit from two linked pictures', async ({ reel }) => {
  await reel.start()
  const a = await reel.media('image')
  const b = await reel.media('portrait')
  const id = await reel.add('image', { prompt: `put @${'image-' + reel.tag} into the room ${reel.tag}`, inputs: [a.id, b.id] })
  await reel.generate(id)
  const job = await waitJob(reel.tag)
  expect(nodesOf(job, 'LoadImage').length).toBeGreaterThanOrEqual(2)
  expect(job.classes).toContain('TextEncodeQwenImage21')
  await reel.done(id)
})

const VIDEO = [
  { mode: 'text', inputs: [], check: (j) => expect(j.classes).toContain('MiniMaxH3ImageToVideo') },
  { mode: 'image', inputs: ['image'], check: (j) => expect(nodeOf(j, 'MiniMaxH3ImageToVideo').inputs.first_frame).toBeTruthy() },
  { mode: 'frames', inputs: ['image', 'portrait'], check: (j) => expect(nodeOf(j, 'MiniMaxH3ImageToVideo').inputs.last_frame).toBeTruthy() },
  { mode: 'reference', inputs: ['image', 'video', 'speech'], check: (j) => expect(j.classes).toContain('MiniMaxH3ReferenceToVideo') },
  { mode: 'videoRef', inputs: ['video'], check: (j) => expect(j.classes).toContain('MiniMaxH3ReferenceToVideo') },
  { mode: 'talking', inputs: ['portrait', 'speech'], check: (j) => expect(j.classes).toContain('LoadAudio') },
]

for (const c of VIDEO) {
  test(`video mode ${c.mode}`, async ({ reel }) => {
    await reel.start()
    const inputs = []
    for (const kind of c.inputs) inputs.push((await reel.media(kind)).id)
    const id = await reel.add('video', { prompt: `a lantern drifts in the wind ${reel.tag}`, inputs, settings: { mode: c.mode, duration: 5 } })
    await reel.generate(id)
    const job = await waitJob(reel.tag)
    expect(job.status, JSON.stringify(job.error)).toBe('success')
    c.check(job)
    await reel.done(id)
  })
}

test('video panel: text mode picked by hand, fast quality, 10 s, two takes', async ({ reel, page }) => {
  await reel.start()
  const id = await reel.add('video', { prompt: `snow falls on a quiet street ${reel.tag}` })
  await reel.select(id)
  await pickMode(page, T('gen.mode.text'))
  await setting(page, T('gen.speed'), T('quality.fast'))
  await setting(page, T('gen.videoDuration'), 10)
  await setting(page, T('gen.count'), T('gen.videoCountN', 2))
  await page.keyboard.press('Escape')
  await reel.generate(id)
  const jobs = await waitJob(reel.tag, { count: 2 })
  for (const job of jobs) {
    expect(byTitle(job, '@turbo').inputs.value).toBe(true)
    expect(byTitle(job, '@seconds').inputs.value).toBe(10)
  }
  const done = await reel.done(id)
  expect(done.outputs.length).toBe(2)
})

test('long video: planned by the agent, keyframes and takes joined here', async ({ reel }) => {
  await reel.start()
  const id = await reel.add('video', { prompt: `a winter morning around a cabin ${reel.tag}`, settings: { mode: 'long', duration: 30 } })
  await reel.generate(id)
  const done = await reel.done(id, { timeout: 150 })
  expect(done.outputs[0]).toMatch(/view/)
  const { nodes } = await reel.canvas()
  expect(nodes.filter((n) => n.type === 'video').length).toBeGreaterThanOrEqual(3)
})

test('music with lyrics, sound effect and speech with speed', async ({ reel }) => {
  await reel.start()
  const music = await reel.add('audio', { model: 'ace-step', prompt: `pop, female vocals ${reel.tag}m`, settings: { duration: 30, lyrics: '[verse]\nsnow falls' } })
  const sfx = await reel.add('audio', { model: 'stable-audio', prompt: `wind through pines ${reel.tag}s`, settings: { duration: 10 } })
  const speech = await reel.add('audio', { model: 'kokoro', prompt: `hello there ${reel.tag}k`, settings: { speed: 1.3 } })
  for (const id of [music, sfx, speech]) await reel.generate(id)
  const m = await waitJob(`${reel.tag}m`)
  expect(nodeOf(m, 'TextEncodeAceStepAudio').inputs.lyrics).toContain('snow falls')
  const s = await waitJob(`${reel.tag}s`)
  expect(nodeOf(s, 'EmptyLatentAudio').inputs.seconds).toBe(10)
  const k = await waitJob(`${reel.tag}k`)
  expect(nodeOf(k, 'KokoroGenerator').inputs.speed).toBeCloseTo(1.3)
  for (const id of [music, sfx, speech]) await reel.done(id)
})

test('voice clone from a linked recording, CosyVoice and IndexTTS', async ({ reel }) => {
  await reel.start()
  const ref = await reel.media('speech')
  const cosy = await reel.add('audio', { model: 'cosyvoice', prompt: `you can do it ${reel.tag}c`, inputs: [ref.id] })
  const index = await reel.add('audio', { model: 'index-tts', prompt: `you can do it ${reel.tag}i`, inputs: [ref.id] })
  await reel.generate(cosy)
  await reel.generate(index)
  const c = await waitJob(`${reel.tag}c`)
  expect(c.classes.some((k) => k.startsWith('FL_CosyVoice3'))).toBe(true)
  const i = await waitJob(`${reel.tag}i`)
  expect(i.classes).toContain('easy indexTTSGenerateSimple')
})

test('text node writes with the agent, script node plans shots', async ({ reel }) => {
  await reel.start()
  const text = await reel.add('text', { prompt: `write a two line poem about snow ${reel.tag}` })
  await reel.generate(text)
  const t = await reel.done(text)
  expect(t.text).toContain('假 LLM')
  const script = await reel.add('script', { prompt: `a fox finds a lantern ${reel.tag}` })
  await reel.generate(script)
  const s = await reel.done(script)
  expect(s.shots).toBe(2)
})
