import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect } from '@playwright/test'

import { COMFY, OUT, T } from './env.mjs'

const EXT = { image: 'png', portrait: 'png', video: 'mp4', long: 'mp4', silent: 'mp4', audio: 'flac', speech: 'flac' }
const TYPES = { png: 'image/png', mp4: 'video/mp4', flac: 'audio/flac' }

export async function comfy(path, init = {}) {
  const res = await fetch(COMFY + path, init.body && typeof init.body !== 'string' && !(init.body instanceof FormData) ? { ...init, headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) } : init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

export const readItems = async (kind) => (await comfy(`/api/comfyreel/${kind}`)).items

export async function pruneItems(kind, keep) {
  for (const item of await readItems(kind)) if (!keep(item)) await comfy(`/api/comfyreel/${kind}/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
}

export const readPref = async (key, fallback = null) => (await comfy(`/api/comfyreel/prefs/${key}`)).value ?? fallback

export const writePref = (key, value) => comfy(`/api/comfyreel/prefs/${key}`, { method: 'PUT', body: { value } })

async function mcpCall(project, name, args = {}) {
  const res = await comfy(`/comfyreel/mcp?project=${encodeURIComponent(project)}`, { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } })
  const result = res.result ?? {}
  const text = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
  if (res.error || result.isError) throw new Error(`mcp ${name}: ${res.error?.message ?? text}`)
  try { return JSON.parse(text) } catch { return text }
}

let counter = 0

export class Reel {
  constructor(page, info) {
    this.page = page
    const slug = info.titlePath.slice(1).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-40)
    this.tag = `e2e${process.pid.toString(36)}${(++counter).toString(36)}${Date.now().toString(36).slice(-4)}`
    this.slug = `${slug}-${this.tag}`
    this.project = `e2e-${this.slug}`
    this.projects = [this.project]
  }

  async newProject(name = this.slug) {
    await writePref('toolbar-picks', {})
    await comfy(`/comfyreel/projects/${this.project}`, { method: 'PUT', body: { base: 0, project: { name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 0.6 } } } })
    return this.project
  }

  async open(project = this.project) {
    this.project = project
    await this.page.goto(`${COMFY}/comfyreel/?project=${project}`)
    await expect(this.page.locator('.react-flow__pane')).toBeVisible({ timeout: 45000 })
    await expect.poll(() => this.mcp('get_canvas').then(() => true, () => false), { timeout: 20000 }).toBe(true)
  }

  async start(name) {
    await this.newProject(name)
    await this.open()
  }

  mcp(name, args) {
    return mcpCall(this.project, name, args)
  }

  async upload(kind = 'image', name) {
    const ext = EXT[kind]
    const file = name ?? `${this.slug}-${kind}.${ext}`
    const body = new FormData()
    body.append('image', new Blob([readFileSync(join(OUT, 'inputs', `${kind}.${ext}`))], { type: TYPES[ext] }), file)
    body.append('subfolder', 'comfyreel')
    body.append('type', 'input')
    body.append('overwrite', 'true')
    const res = await comfy('/api/upload/image', { method: 'POST', body })
    return { url: `/api/view?${new URLSearchParams({ filename: res.name, subfolder: res.subfolder ?? 'comfyreel', type: 'input' })}`, token: res.name }
  }

  async media(kind = 'image', fields = {}) {
    const { url, token } = await this.upload(kind)
    const nodeKind = kind === 'portrait' ? 'image' : ['long', 'silent'].includes(kind) ? 'video' : kind === 'speech' ? 'audio' : kind
    const { id } = await this.mcp('add_node', { kind: nodeKind, url, name: fields.name ?? `${kind}-${this.tag}`, ...fields })
    return { id, url, token }
  }

  async add(kind, fields = {}) {
    const { id } = await this.mcp('add_node', { kind, ...fields })
    return id
  }

  node(id) {
    return this.page.locator(`.react-flow__node[data-id="${id}"]`)
  }

  async settled() {
    const read = () => this.page.locator('.react-flow__viewport').evaluate((el) => el.style.transform)
    await this.page.waitForTimeout(80)
    let last = await read()
    await expect.poll(async () => {
      const now = await read()
      const same = now === last
      last = now
      return same
    }, { intervals: [120] }).toBe(true)
  }

  async select(id) {
    await this.mcp('focus', { ids: [id] })
    await this.settled()
    const node = this.node(id)
    await expect(node).toBeVisible()
    await node.click({ position: { x: 12, y: 12 } })
    await expect(node).toHaveClass(/selected/)
    return node
  }

  async canvas() {
    return this.mcp('get_canvas')
  }

  async info(id) {
    const { nodes } = await this.canvas()
    return nodes.find((n) => n.id === id)
  }

  async done(id, { timeout = 60 } = {}) {
    const until = Date.now() + timeout * 1000
    let node
    do {
      const res = await this.mcp('wait_nodes', { ids: [id], timeout_s: Math.max(1, Math.round((until - Date.now()) / 1000)) })
      node = res.nodes[0]
      if (node.status !== 'idle') break
      await this.page.waitForTimeout(300)
    } while (Date.now() < until)
    expect(node.status, JSON.stringify(node)).toBe('done')
    return node
  }

  async newNodes(before) {
    const { nodes } = await this.canvas()
    return nodes.filter((n) => !before.some((b) => b.id === n.id))
  }

  button(key, ...args) {
    return this.page.getByRole('button', { name: T(key, ...args), exact: true })
  }

  text(key, ...args) {
    return this.page.getByText(T(key, ...args), { exact: true })
  }

  bar() {
    return this.page.locator('.cr-tb-host .cr-tb')
  }

  async tool(label) {
    await this.bar().getByRole('button', { name: label, exact: true }).first().click()
  }

  async menu(item) {
    const splits = this.bar().locator('.cr-tb-split')
    await expect(splits.first()).toBeVisible()
    const entry = this.page.getByRole('menuitem', { name: item, exact: true })
    for (let i = 0; i < await splits.count(); i++) {
      const more = splits.nth(i).locator('.cr-tb-split-more')
      if (!(await more.getAttribute('aria-expanded') === 'true')) await more.click()
      if (await entry.waitFor({ state: 'visible', timeout: 500 }).then(() => true, () => false)) return entry.evaluate((el) => el.click())
    }
    await this.page.keyboard.press('Escape')
    throw new Error(`no toolbar menu has ${item}`)
  }

  async added(before, count = 1) {
    let found = []
    await expect.poll(async () => {
      found = await this.newNodes(before)
      return found.length
    }, { message: 'new canvas node' }).toBeGreaterThanOrEqual(count)
    return count === 1 ? found[0] : found
  }

  async generate(id) {
    await this.select(id)
    const go = this.page.locator('.cr-gen .cr-gen-go')
    await expect(go).toBeEnabled()
    const box = await go.boundingBox()
    if (box.y + box.height > this.page.viewportSize().height - 80) await this.panUp()
    await go.click()
  }

  async panUp() {
    await this.page.mouse.move(200, 150)
    await this.page.mouse.wheel(0, 300)
    await this.settled()
  }

  async cleanup() {
    await this.page.flushCoverage?.()
    for (const page of this.page.context().pages()) await page.goto('about:blank').catch(() => {})
    for (const p of this.projects) await comfy(`/comfyreel/projects/${p}`, { method: 'DELETE' }).catch(() => {})
  }
}
