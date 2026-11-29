import { T } from '../lib/env.mjs'
import { nodeOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { comfy } from '../lib/reel.mjs'

async function source(reel) {
  await reel.start()
  const src = await reel.media('audio')
  await reel.select(src.id)
  await expect(reel.bar()).toBeVisible()
  return { src, before: (await reel.canvas()).nodes }
}

test('trim the default range', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.tool(T('tb.audio.trim'))
  await page.locator('.cr-tb-save').click()
  const job = await waitJob(src.token)
  expect(nodeOf(job, 'TrimAudioDuration').inputs.duration).toBeGreaterThan(0)
})

test('speed up by two steps', async ({ reel, page }) => {
  const { src } = await source(reel)
  await reel.tool(T('tb.audio.speed'))
  const plus = page.locator('.cr-tb-stepper button').last()
  await plus.click()
  await plus.click()
  await page.locator('.cr-tb-save').click()
  const job = await waitJob(src.token)
  expect(nodeOf(job, 'ComfyReelSpeed').inputs.rate).toBeCloseTo(1.2)
})

test('smart split asks the agent and makes one clip node', async ({ reel }) => {
  const { before } = await source(reel)
  await reel.menu(T('media.split.smart'))
  const node = await reel.added(before)
  expect(node.type).toBe('audio')
})

test('custom split from an instruction', async ({ reel, page }) => {
  const { before } = await source(reel)
  await reel.menu(T('media.split.custom'))
  await page.locator('.cr-mt-split').fill('cut at 2 seconds')
  await page.locator('.cr-tb-save').click()
  await reel.added(before)
})

test('vocals, instrumental and save as a voice', async ({ reel, page }) => {
  const { src, before } = await source(reel)
  await reel.menu(T('tb.stem.vocals'))
  await reel.select(src.id)
  await reel.menu(T('tb.stem.instrumental'))
  const nodes = await reel.added(before, 2)
  for (const n of nodes) await reel.generate(n.id)
  await waitJob(src.token, { count: 2 })
  await reel.select(src.id)
  await reel.tool(T('tools.saveVoice'))
  await page.locator('.cr-tb-text').fill(`voice ${reel.tag}`)
  await page.locator('.cr-tb-save').click()
  let saved
  await expect.poll(async () => {
    saved = (await comfy('/api/comfyreel/voices')).voices.find((v) => v.name === `voice ${reel.tag}`)
    return !!saved
  }).toBe(true)
  await comfy(`/api/comfyreel/voices/${encodeURIComponent(saved.id)}`, { method: 'DELETE' })
})
