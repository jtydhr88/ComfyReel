import { expect } from '@playwright/test'

import { T } from './env.mjs'
import { until } from './story.mjs'

export async function openCut(reel, kinds = ['video', 'silent']) {
  const srcs = []
  for (const k of kinds) srcs.push(await reel.media(k, { name: `${k}-${reel.tag}` }))
  const id = await reel.add('edit', { name: `cut-${reel.tag}`, inputs: srcs.map((s) => s.id) })
  await reel.mcp('focus', { ids: [id] })
  await reel.node(id).locator('.cr-edit-open').click()
  await expect(reel.page.locator('.cr-tl-screen')).toBeVisible()
  await expect(clips(reel.page)).toHaveCount(srcs.length)
  return { id, srcs }
}

export const clips = (page, kind = 'video') => page.locator(`.cr-tl-clip.is-${kind}`)

export const barButton = (page, key, ...args) => page.locator('.cr-tl-bar').getByTitle(T(key, ...args), { exact: true })

export async function seek(page, seconds) {
  const second = await page.locator('.cr-tl-tick').first().evaluate((el) => el.getBoundingClientRect().width)
  await page.locator('.cr-tl-ruler').click({ position: { x: Math.round(seconds * second), y: 8 } })
  await expect(page.locator('.cr-tl-time').first()).toHaveText(`00:${String(Math.floor(seconds)).padStart(2, '0')}`)
}

export async function timeline(reel, id, check) {
  return (await until(reel, id, (n) => n.data.timeline && check(n.data.timeline), 'saved timeline')).data.timeline
}

export const mainOf = (tl) => tl.clips.filter((c) => c.type === 'video' && c.zIndex === tl.videoTrackCount - 1).sort((a, b) => a.startTime - b.startTime)

export async function spin(page, label, value) {
  const box = page.locator('.cr-tl-side').getByRole('spinbutton', { name: label })
  await box.fill(String(value))
  await box.press('Enter')
}
