import { expect } from '@playwright/test'

import { T } from './env.mjs'
import { llmLog } from './fake.mjs'
import { comfy } from './reel.mjs'

export async function saved(reel) {
  const p = await comfy(`/comfyreel/projects/${reel.project}`)
  return p.project ?? p
}

async function savedNode(reel, id) {
  return (await saved(reel)).nodes.find((n) => n.id === id)
}

export async function until(reel, id, check, message = 'saved node state') {
  let node
  await expect.poll(async () => {
    node = await savedNode(reel, id)
    try { return !!node && !!check(node) } catch { return false }
  }, { message, timeout: 20000 }).toBe(true)
  return node
}

export async function savedWhere(reel, pick, count = 1) {
  let found = []
  await expect.poll(async () => {
    found = (await saved(reel)).nodes.filter(pick)
    return found.length
  }, { message: 'saved nodes', timeout: 20000 }).toBeGreaterThanOrEqual(count)
  return found
}

const shotRow = (tag, i, extra = {}) => ({
  number: i + 1,
  duration: 5 + i,
  plot: `镜头${i + 1}：小狐狸${['抬头', '奔跑', '停下'][i % 3]} ${tag}`,
  shot_size: ['中景', '远景', '特写'][i % 3],
  camera: '推',
  lighting: '月光',
  emotion: '好奇',
  dialogue: i === 0 ? '小狐狸：你好！' : '',
  audio: '风声',
  characters: ['c1'],
  scenes: ['s1'],
  image_prompt: `first frame ${i + 1} ${tag}`,
  video_prompt: `motion ${i + 1} ${tag}`,
  ...extra,
})

export function scriptArgs(tag, n = 3, extra = {}) {
  return {
    title: `雪夜 ${tag}`,
    style: '冷色调电影感',
    characters: [{ id: 'c1', name: '小狐狸', description: `橙色的小狐狸 ${tag}` }],
    scenes: [{ id: 's1', name: '雪林', description: `夜晚的松林 ${tag}` }],
    shots: Array.from({ length: n }, (_, i) => shotRow(tag, i)),
    ...extra,
  }
}

export async function makeScript(reel, n = 3, extra = {}) {
  const { id } = await reel.mcp('create_script', scriptArgs(reel.tag, n, extra))
  return id
}

export async function openScript(reel, id) {
  await reel.mcp('focus', { ids: [id] })
  await reel.node(id).getByRole('button', { name: T('shots.open'), exact: true }).click()
  const editor = reel.page.locator('.cr-sc-editor')
  await expect(editor).toBeVisible()
  return editor
}

export function rows(page) {
  return page.locator('.cr-sc-table .cr-sc-row:not(.cr-sc-headrow)')
}

export function cell(page, row, col) {
  return rows(page).nth(row).getByTitle(T('shots.editCell', T(`shots.col.${col}`)), { exact: true })
}

export async function stage(page, i) {
  await page.locator('.cr-sc-steps > button').nth(i).click()
  await expect(page.locator('.cr-sc-steps > button').nth(i)).toHaveClass(/is-current/)
}

export async function confirmAsk(page) {
  const dialog = page.locator('.cr-ask-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('footer button').last().click()
  await expect(dialog).toBeHidden()
}

export async function linkImage(reel, name) {
  const { url } = await reel.upload('image', `${reel.slug}-${name}.png`)
  const { id } = await reel.mcp('add_node', { kind: 'image', url, name })
  return id
}

export async function llmSince(since, pick) {
  let found = []
  await expect.poll(async () => {
    found = (await llmLog(since)).filter(pick)
    return found.length
  }, { message: 'fake llm request', timeout: 20000 }).toBeGreaterThan(0)
  return found
}

export const sysText = (entry) => entry.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')

export async function llmMark() {
  return (await llmLog(0)).length
}
