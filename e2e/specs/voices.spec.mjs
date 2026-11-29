import { T } from '../lib/env.mjs'
import { fakeSeq, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { comfy } from '../lib/reel.mjs'

const VOICES = '/api/comfyreel/voices'

const savedVoices = async () => (await comfy(VOICES)).voices

async function dropVoices(part) {
  for (const v of await savedVoices()) if (v.name.includes(part)) await comfy(`${VOICES}/${encodeURIComponent(v.id)}`, { method: 'DELETE' })
}

async function openVoices(reel, page) {
  await reel.start()
  const id = await reel.add('audio', { model: 'kokoro', prompt: `hello ${reel.tag}` })
  await reel.select(id)
  await page.locator(`.cr-gen [title="${T('voice.switch')}"]`).click()
  await expect(page.locator('.cr-voice-dialog')).toBeVisible()
  return id
}

test('voice dialog: filter, favourite and pick a built-in voice', async ({ reel, page }) => {
  const id = await openVoices(reel, page)
  const dialog = page.locator('.cr-voice-dialog')
  await dialog.locator('.cr-voice-search input').fill('xiao')
  await dialog.locator('.cr-voice-search input').fill('')
  await dialog.locator('.cr-voice-tool').click()
  await page.locator('.cr-voice-filter .cr-opt-row button', { hasText: T('voice.tag.male') }).first().click()
  await expect(dialog.locator('.cr-voice-card').first()).toContainText(T('voice.tag.male'))
  await page.locator('.cr-voice-filter .cr-opt-row button', { hasText: T('voice.tag.all') }).nth(1).click()
  await dialog.locator('.cr-voice-tool').click()
  await expect(page.locator('.cr-voice-filter')).toHaveCount(0)
  await dialog.locator('.cr-voice-card .cr-voice-star').first().click()
  await dialog.locator('.cr-voice-tabs button', { hasText: T('voice.tab.favs') }).click()
  await dialog.locator('.cr-voice-card .cr-voice-star').first().click()
  await dialog.locator('.cr-voice-tabs button').first().click()
  const card = dialog.locator('.cr-voice-card').nth(1)
  const name = await card.locator('b').innerText()
  await card.locator('.cr-voice-pick').click()
  await expect.poll(async () => (await reel.info(id)).settings.voice).toBeTruthy()
  await expect(page.locator(`.cr-gen [title="${T('voice.switch')}"]`)).toContainText(name)
})

test('design a voice from a description and save it', async ({ reel, page }) => {
  const since = await fakeSeq()
  await openVoices(reel, page)
  await page.locator('.cr-voice-clone-btn', { hasText: T('vd.designNew') }).click()
  const form = page.locator('.cr-vrec-dialog')
  await form.locator('.cr-vd-fields select').nth(2).selectOption({ index: 1 })
  await form.locator('.cr-vd-wide textarea').fill(`a warm low voice ${reel.tag}`)
  await form.locator('.cr-vrec-go').click()
  const job = await waitJob('VoxCPM_TTS', { since })
  expect(job.classes).toContain('VoxCPM_TTS')
  await form.locator('.cr-vd-name').fill(`vd-${reel.tag}`)
  await form.locator('.cr-vrec-go', { hasText: T('vd.saveVoice') }).click()
  await expect.poll(async () => (await savedVoices()).some((v) => v.name === `vd-${reel.tag}`)).toBe(true)
  await dropVoices(reel.tag)
})

test('clone a voice from an audio node on the canvas', async ({ reel, page }) => {
  const since = await fakeSeq()
  await reel.start()
  await reel.media('speech', { name: `clip-${reel.tag}` })
  const id = await reel.add('audio', { model: 'kokoro', prompt: `hello ${reel.tag}` })
  await reel.select(id)
  await page.locator(`.cr-gen [title="${T('voice.switch')}"]`).click()
  await page.locator('.cr-voice-clone-btn', { hasText: T('voice.cloneNew') }).click()
  const form = page.locator('.cr-vrec-dialog')
  // clips are listed with their length (and node, when names repeat)
  const select = form.locator('.cr-vrec-clip select')
  await select.selectOption(await select.locator('option', { hasText: `clip-${reel.tag}` }).getAttribute('value'))
  await form.locator('.cr-vrec-go').click()
  await waitJob('ComfyReelDenoise', { since }).catch(() => null)
  await form.locator('.cr-vrec-register input').fill(`vc-${reel.tag}`)
  await form.locator('.cr-vd-fields select').nth(2).selectOption({ index: 1 })
  await form.locator('.cr-vrec-go').click()
  await expect.poll(async () => (await savedVoices()).some((v) => v.name === `vc-${reel.tag}`)).toBe(true)
  await dropVoices(reel.tag)
})
