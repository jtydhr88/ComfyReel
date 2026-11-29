import { join } from 'node:path'

import { expect } from '@playwright/test'

import { OUT, T } from './env.mjs'
import { fakeLog } from './fake.mjs'
import { comfy } from './reel.mjs'

export const input = (name) => join(OUT, 'inputs', name)

const dialog = (page) => page.locator('.cr-ask-dialog')

export async function answer(page, ok = true) {
  const d = dialog(page)
  await expect(d).toBeVisible()
  const text = await d.locator('p').innerText()
  await d.locator('footer button').nth(ok ? 1 : 0).click()
  await expect(d).toHaveCount(0)
  return text
}

export const context = (page) => page.locator('.cr-context')

export async function rightClick(reel, id) {
  await reel.mcp('focus', { ids: [id] })
  const node = reel.node(id)
  await expect(node).toBeVisible()
  await node.click({ button: 'right', position: { x: 20, y: 20 } })
  await expect(context(reel.page)).toBeVisible()
  return context(reel.page)
}

export async function paneClick(page, at = [0.08, 0.5], opts = {}) {
  const pane = page.locator('.react-flow__pane')
  const box = await pane.boundingBox()
  await pane.click({ position: { x: box.width * at[0], y: box.height * at[1] }, ...opts })
}

export async function pick(page, label) {
  const item = page.locator('.cr-context .cr-menu-item', { hasText: label }).first()
  await expect(item).toBeEnabled()
  await item.evaluate((el) => el.click())
}

export async function lastSeq() {
  return (await fakeLog()).reduce((m, j) => Math.max(m, j.seq), 0)
}

export async function jobAfter(seq, test, { timeout = 30000 } = {}) {
  let found
  await expect.poll(async () => {
    found = (await fakeLog(seq)).find((j) => test(j) && j.status !== 'pending' && j.status !== 'running')
    return !!found
  }, { timeout, message: 'fake job after seq' }).toBe(true)
  return found
}

export const toast = (page, key, ...args) => page.locator('.cr-canvas-toast',{ hasText: T(key, ...args) }).first()

export async function dropProjects(tag) {
  for (const trashed of ['', '?trashed=1']) {
    const { projects } = await comfy(`/comfyreel/projects${trashed}`)
    for (const p of projects.filter((x) => x.name.includes(tag))) await comfy(`/comfyreel/projects/${p.id}`, { method: 'DELETE' }).catch(() => {})
  }
}

export async function selectMany(reel, ids) {
  await reel.mcp('focus', { ids })
  await expect.poll(async () => (await reel.canvas()).selection.length).toBe(ids.length)
}
