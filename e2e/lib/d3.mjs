import { join } from 'node:path'

import { OUT, T } from './env.mjs'
import { glb } from '../../tools/fake-comfy/glb.mjs'
import { llmRules } from './fake.mjs'
import { expect, test } from './fixtures.mjs'
import { comfy } from './reel.mjs'

export { expect, test }

export async function addDirector(reel) {
  const page = reel.page
  const before = (await reel.canvas()).nodes
  const pane = page.locator('.react-flow__pane')
  const box = await pane.boundingBox()
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 3)
  await page.locator('.cr-add-menu .cr-menu-item').filter({ has: page.getByText(T('add.director3d'), { exact: true }) }).click()
  const node = await reel.added(before)
  expect(node.type).toBe('director3d')
  return node.id
}

export async function openEditor(reel, id) {
  const page = reel.page
  await reel.mcp('focus', { ids: [id] })
  await reel.node(id).locator('.d3-node-open').click()
  const editor = page.locator('.d3-editor')
  await expect(editor).toBeVisible({ timeout: 20000 })
  await expect(editor.locator('.d3-canvas-host canvas').first()).toBeVisible({ timeout: 20000 })
  return editor
}

export async function director(reel) {
  await reel.start()
  const id = await addDirector(reel)
  const editor = await openEditor(reel, id)
  return { id, editor, page: reel.page }
}

export async function summary(reel, id) {
  const res = await reel.mcp('director_apply', { target_node: id, commands: [{ op: 'read' }] })
  return res.scene_summary
}

export async function composition(reel, id) {
  const res = await comfy(`/comfyreel/projects/${reel.project}`)
  const nodes = res.project?.nodes ?? res.nodes ?? []
  return nodes.find((n) => n.id === id)?.data?.composition ?? null
}

export async function saved(reel, id, pick, expected) {
  await expect.poll(async () => {
    try { return pick(await composition(reel, id)) } catch { return undefined }
  }, { timeout: 20000 }).toEqual(expected)
}

export async function openNav(page, key) {
  await page.locator(`.d3-editor .d3-nav-btn[title="${T(`d3.nav.${key}`)}"]`).click()
  await expect(page.locator('.d3-editor .d3-panel-title')).toHaveText(T(`d3.nav.${key}`))
}

export async function closeEditor(page) {
  await page.locator(`.d3-editor .d3-left-head .d3-icon-btn[title="${T('d3.close')}"]`).click()
  await expect(page.locator('.d3-editor')).toHaveCount(0)
}

const exact = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

export const treeRow = (page, label) => page.locator('.d3-editor .d3-tree-row').filter({ has: page.locator('.d3-tree-label', { hasText: exact(label) }) })

export const listItem = (page, label) => page.locator('.d3-editor .d3-list-item').filter({ hasText: exact(label) })

export const menuItem = (page, label) => page.locator('.d3-menu .cr-menu-item').filter({ hasText: exact(label) })

export const field = (page, label) => page.locator('.d3-right .d3-field').filter({ has: page.locator('.d3-label', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\??$`) }) }).first()

export async function focusEditor(page) {
  await page.locator('.d3-right-head').click()
}

export async function setAxis(page, label, axis, value) {
  const input = field(page, label).locator('.d3-num').filter({ has: page.locator('.d3-num-axis', { hasText: exact(axis) }) }).locator('input')
  await input.click()
  await input.fill(String(value))
  await input.press('Enter')
}

export async function setBox(input, value) {
  await input.click()
  await input.fill(String(value))
  await input.press('Enter')
}

function libraryGlb() {
  const buf = glb({ skinned: true, animated: true })
  const len = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + len).toString())
  json.animations = ['Walk_Loop', 'Jog_Fwd_Loop', 'Greeting'].map((name) => ({ ...json.animations[0], name }))
  const text = Buffer.from(JSON.stringify(json))
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const rest = buf.subarray(20 + len)
  const head = Buffer.alloc(20)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + padded.length + rest.length, 8)
  head.writeUInt32LE(padded.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  return Buffer.concat([head, padded, rest])
}

export async function withLibrary(page) {
  const body = libraryGlb()
  await page.route(/\/comfyreel\/scene3d\/animations\/.*\.glb$/, (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'model/gltf-binary' } }))
}

export async function rules() {
  const { default: list } = await import('../llm/d3.mjs')
  await llmRules(list, true)
}

export async function upload(reel, kind, name) {
  const { url } = await reel.upload(kind, name)
  return url
}

export const inputFile = (kind) => join(OUT, 'inputs', kind)

export async function pickFile(page, trigger, file) {
  const chooser = page.waitForEvent('filechooser')
  await trigger()
  await (await chooser).setFiles(file)
}
