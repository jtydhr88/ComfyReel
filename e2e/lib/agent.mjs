import { expect } from '@playwright/test'

import { COMFY, T } from './env.mjs'
import { llmLog } from './fake.mjs'
import { comfy } from './reel.mjs'

export const panel = (page) => page.locator('.cr-agent')
export const prompt = (page) => page.locator('.cr-agent .cr-gen-prompt')
const bots = (page) => page.locator('.cr-agent .cr-msg-bot')
export const users = (page) => page.locator('.cr-agent .cr-msg-user')
export const lastBot = (page) => bots(page).last()
export const sendButton = (page) => page.locator('.cr-agent .cr-gen-go')

export async function openAgent(page) {
  await page.getByRole('button', { name: T('director.name'), exact: true }).click()
  await expect(panel(page)).toBeVisible()
  await expect(page.locator('.cr-agent .cr-agent-picked')).not.toHaveText(T('bot.pickAgent'))
  return panel(page)
}

export async function say(page, text) {
  await prompt(page).fill(text)
  await expect(sendButton(page)).toBeEnabled()
  await prompt(page).press('Enter')
  await expect(users(page).filter({ hasText: text.trim() }).first()).toBeVisible()
}

export async function settled(page, count) {
  if (count !== undefined) await expect(bots(page)).toHaveCount(count)
  await expect(lastBot(page).locator('.cr-msg-actions')).toBeVisible({ timeout: 30000 })
  return lastBot(page)
}

export async function turn(page, text) {
  const before = await bots(page).count()
  await say(page, text)
  return settled(page, before + 1)
}

export async function seed(reel, nodes) {
  await reel.start()
  const ids = {}
  for (const [fixed, kind, fields] of nodes) ids[await reel.add(kind, fields)] = fixed
  let project
  await expect.poll(async () => {
    project = await comfy(`/comfyreel/projects/${reel.project}`)
    return Object.keys(ids).every((id) => project.nodes.some((n) => n.id === id))
  }).toBe(true)
  const swap = (id) => ids[id] ?? id
  project.nodes = project.nodes.map((n) => ({ ...n, id: swap(n.id), parentId: n.parentId && swap(n.parentId) }))
  project.edges = project.edges.map((e) => ({ ...e, id: `e-${swap(e.source)}-${swap(e.target)}`, source: swap(e.source), target: swap(e.target) }))
  const { rev, ...body } = project
  await comfy(`/comfyreel/projects/${reel.project}`, { method: 'PUT', body: { base: rev, project: body } })
  await reel.open()
  await expect.poll(async () => (await reel.canvas()).nodes.map((n) => n.id).sort().join()).toBe(Object.values(ids).sort().join())
}

export const chats = async (reel) => (await comfy(`/comfyreel/bot/chats?project=${encodeURIComponent(reel.project)}`)).chats

export const chat = (id) => comfy(`/comfyreel/bot/chats/${id}`)

export async function llmCalls(token) {
  const log = await llmLog()
  return log.filter((e) => e.messages.some((m) => JSON.stringify(m.content ?? '').includes(token)))
}

export async function llmUser(token) {
  let found = []
  await expect.poll(async () => {
    found = (await llmCalls(token)).map((e) => {
      const user = [...e.messages].reverse().find((m) => m.role === 'user')
      return typeof user.content === 'string' ? user.content : user.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n')
    }).filter((text) => text.includes(token))
    return found.length
  }, { message: `llm request mentioning ${token}` }).toBeGreaterThan(0)
  return found.at(-1)
}

const SKILLS = `${COMFY}/api/comfyreel/skills`

export async function writeSkill(id, text) {
  const res = await fetch(`${SKILLS}/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ folder: false, files: { 'SKILL.md': text } }) })
  if (!res.ok) throw new Error(`write skill ${id}: ${res.status}`)
}

async function storedSkills() {
  const res = await fetch(SKILLS)
  return res.ok ? (await res.json()).skills : []
}

export async function skillTexts(token) {
  const all = {}
  for (const { id, folder, files } of await storedSkills()) {
    const texts = folder ? Object.entries(files).map(([path, text]) => [`${id}/${path}`, text]) : [[`${id}.md`, files['SKILL.md']]]
    if (texts.some(([path, text]) => path.includes(token) || text.includes(token))) Object.assign(all, Object.fromEntries(texts))
  }
  return all
}

export async function dropSkills(token) {
  const ids = new Set(Object.keys(await skillTexts(token)).map((p) => p.split('/')[0].replace(/\.md$/, '')))
  for (const id of ids) await fetch(`${SKILLS}/${id}`, { method: 'DELETE' })
}
