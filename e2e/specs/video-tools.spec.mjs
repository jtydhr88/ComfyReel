import { clickAt, stroke } from '../lib/draw.mjs'
import { T } from '../lib/env.mjs'
import { nodeOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'

async function source(reel, kind = 'video') {
  await reel.start()
  const src = await reel.media(kind)
  await reel.select(src.id)
  await expect(reel.bar()).toBeVisible()
  return { src, before: (await reel.canvas()).nodes }
}

test('upscale to 1080p from the card', async ({ reel, page }) => {
  const { src, before } = await source(reel)
  await reel.tool(T('tools.upscale'))
  const node = await reel.added(before)
  await reel.select(node.id)
  await page.locator('.cr-gen').getByRole('button', { name: '1080p', exact: true }).click()
  await reel.generate(node.id)
  const job = await waitJob(src.token)
  expect(nodeOf(job, 'ComfyReelUpscaleFrames').inputs).toMatchObject({ width: 1920, height: 1080 })
  await reel.done(node.id)
})

test('extract audio makes a track and a silent copy', async ({ reel }) => {
  const { src, before } = await source(reel)
  await reel.menu(T('tools.extractAudio'))
  await reel.added(before, 2)
  const jobs = await waitJob(src.token, { count: 2 })
  expect(jobs.flatMap((j) => j.classes)).toEqual(expect.arrayContaining(['SaveAudio', 'CreateVideo']))
})

test('vocals from a video and sound effect by description', async ({ reel, page }) => {
  const { src, before } = await source(reel)
  await reel.menu(T('tb.stem.vocals'))
  await reel.added(before)
  await reel.select(src.id)
  await reel.menu(T('tb.stem.sfx'))
  await page.locator('.cr-sfx textarea, .cr-sfx input').first().fill('dog barking')
  await page.locator('.cr-sfx-go').click()
  const jobs = await waitJob(src.token, { count: 2 })
  expect(jobs.flatMap((j) => j.classes)).toEqual(expect.arrayContaining(['ComfyReelSeparate', 'SAMAudioTextSeparator']))
  expect(jobs.flatMap((j) => j.classes)).not.toContain('CreateVideo')
})

test('reshoot the whole clip with a prompt', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('tb.video.reshoot'))
  await page.locator('.cr-tp-video .cr-tp-prompt').fill(`the lantern glows brighter ${reel.tag}`)
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const jobs = await waitJob(reel.tag)
  expect(jobs.classes).toContain('MiniMaxH3ImageToVideo')
})

test('extend 5 s from the end and join', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('tb.video.extend'))
  await page.locator('.cr-tp-video .cr-tp-prompt').fill(`the camera keeps flying ${reel.tag}`)
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const job = await waitJob(reel.tag)
  expect(nodeOf(job, 'MiniMaxH3ImageToVideo').inputs.first_frame).toBeTruthy()
})

test('breakdown writes a script from the clip', async ({ reel, page }) => {
  const { before } = await source(reel)
  await reel.menu(T('breakdown.title'))
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const nodes = await reel.added(before, 2)
  expect(nodes.map((n) => n.type)).toContain('script')
})

test('clip a range and crop the frame', async ({ reel, page }) => {
  const { src, before } = await source(reel)
  await reel.menu(T('tb.video.clip'))
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const trimmed = await waitJob(src.token)
  expect(trimmed.classes).toContain('Video Slice')
  await reel.select(src.id)
  await reel.menu(T('tb.video.crop'))
  await page.getByRole('button', { name: '1:1', exact: true }).click()
  await page.locator('.cr-mask-apply').click()
  const nodes = await reel.added(before, 2)
  expect(nodes.some((n) => n.tool?.type === 'cropVideo')).toBe(true)
  const jobs = await waitJob(src.token, { count: 2 })
  const c = nodeOf(jobs.find((j) => j.classes.includes('VideoCrop')), 'VideoCrop').inputs.crop.crop
  expect(c.width).toBe(c.height)
})

test('depth motion capture at 720p', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('vt.motion'))
  await page.locator('.cr-tp-small').getByRole('button', { name: '720 P' }).click()
  await page.locator('.cr-tp-small .cr-tp-go').click()
  const job = await waitJob(src.token)
  expect(job.classes).toContain('DepthAnythingV2Preprocessor')
})

test('subtitle removal, smart and by region', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('vt.region'))
  await stroke(page, page.locator('.cr-mark').first(), [0.2, 0.75], [0.8, 0.9])
  await page.locator('.cr-vt-go').click()
  const job = await waitJob(src.token)
  expect(job.classes).toContain('VHS_LoadVideo')
})

test('remove an object by clicking it', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('tools.removeObject'))
  await clickAt(page, page.locator('.cr-sm').first(), [0.5, 0.5])
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const jobs = await waitJob(src.token)
  expect(jobs.status).toBe('success')
})

test('modify a subject with a description', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('vt.subject.modify'))
  await clickAt(page, page.locator('.cr-sm').first(), [0.4, 0.5])
  await page.locator('.cr-sm-row input').first().fill('a red coat')
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const job = await waitJob(src.token, { timeout: 45000 })
  expect(JSON.stringify(job.prompt)).toContain('a red coat')
})

test('matting by a text target on a green screen', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.menu(T('media.matting'))
  const panel = page.locator('.cr-tp-video')
  await panel.getByRole('button', { name: T('media.matting.subject.text'), exact: true }).click()
  await panel.locator('.cr-tp-input').fill('person')
  await panel.getByRole('button', { name: T('media.matting.backdrop.green'), exact: true }).click()
  await panel.locator('.cr-tp-go').click()
  const job = await waitJob(src.token)
  expect(job.classes).toContain('SAM3_VideoTrack')
  expect(JSON.stringify(job.prompt)).toContain('person')
})

test('capture the first frame to the canvas', async ({ reel, page }) => {
  const { before } = await source(reel)
  await reel.menu(T('tb.frame.first'))
  const node = await reel.added(before)
  expect(node.type).toBe('image')
})

test('draft to final from a fast take', async ({ reel, page }) => {
  await reel.start()
  const id = await reel.add('video', { prompt: `a quick draft ${reel.tag}`, settings: { quality: 'fast', mode: 'text' } })
  await reel.generate(id)
  await reel.done(id)
  const before = (await reel.canvas()).nodes
  await reel.select(id)
  await reel.menu(T('final.at', '720P'))
  const node = await reel.added(before)
  const done = await reel.done(node.id)
  expect(done.outputs.length).toBe(1)
  const jobs = await waitJob(reel.tag, { count: 2 })
  expect(jobs.at(-1).classes).toContain('MiniMaxH3ReferenceToVideo')
  expect(JSON.stringify(jobs.at(-1).prompt)).toContain('approved rough cut')
})

test('creative opening editor opens from the video toolbar', async ({ reel, page }) => {
  await source(reel)
  await reel.tool(T('op.entry'))
  await expect(page.locator('.cr-op, .cr-opening').first()).toBeVisible()
})
