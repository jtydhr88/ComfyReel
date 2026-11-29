import { join } from 'node:path'

import { OUT, T } from '../lib/env.mjs'
import { waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'

test('video element swap: motion from the clip, look from an uploaded picture', async ({ reel, page }) => {
  await reel.start()
  const src = await reel.media('video')
  await reel.select(src.id)
  await reel.menu(T('vs.title'))
  const panel = page.locator('.cr-tp-video')
  const chooser = page.waitForEvent('filechooser')
  await panel.locator('.cr-vs-add', { hasText: T('vs.upload') }).click()
  await (await chooser).setFiles(join(OUT, 'inputs', 'portrait.png'))
  await expect(panel.locator('.cr-vs-image')).toHaveCount(1)
  await panel.locator('.cr-tp-prompt').fill(`a knight in silver armour ${reel.tag}`)
  await panel.locator('.cr-tp-go').click()
  const job = await waitJob(reel.tag)
  expect(job.classes).toContain('WanVaceToVideo')
  expect(job.classes.some((c) => c === 'DepthAnythingV2Preprocessor' || c === 'DWPreprocessor')).toBe(true)
})

test('replace a subject with a picture', async ({ reel, page }) => {
  await reel.start()
  const src = await reel.media('video')
  await reel.select(src.id)
  await reel.menu(T('vt.subject.replace'))
  await page.locator('.cr-sm').first().click({ position: { x: 200, y: 120 } })
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.cr-sm-row button', { hasText: T('sm.upload') }).click()
  await (await chooser).setFiles(join(OUT, 'inputs', 'portrait.png'))
  await page.locator('.cr-tp-video .cr-tp-go').click()
  const job = await waitJob(src.token, { timeout: 45000 })
  expect(job.classes).toContain('WanVaceToVideo')
})
