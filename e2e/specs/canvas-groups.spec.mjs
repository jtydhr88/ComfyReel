import { answer, dropProjects, selectMany, toast } from '../lib/canvas.mjs'
import { T } from '../lib/env.mjs'
import { fakeControl, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { pruneItems, readItems } from '../lib/reel.mjs'

const bar = (page) => page.locator('.cr-nt').first()
const btn = (page, key, ...args) => bar(page).locator('.cr-nt-btn', { hasText: T(key, ...args) })
const types = async (reel) => (await reel.canvas()).nodes.map((n) => n.type).sort()
const groupOf = async (reel) => (await reel.canvas()).nodes.find((n) => n.type === 'group')

async function drop(page, title, item) {
  await bar(page).locator(`.cr-nt-btn[title="${title}"]`).click()
  await page.locator('.cr-group-menu .cr-menu-item', { hasText: item }).first().click()
}

async function images(reel, n, prompt) {
  const ids = []
  for (let i = 0; i < n; i++) ids.push(await reel.add('image', { prompt: `${prompt} ${i} ${reel.tag}` }))
  return ids
}

test('selection toolbar: arrange in a row, duplicate the selection, group it', async ({ reel, page }) => {
  await reel.start()
  const ids = await images(reel, 3, 'a paper boat')
  await selectMany(reel, ids)
  await drop(page, T('groups.layout'), T('groups.layout.horizontal'))
  await expect.poll(async () => new Set((await reel.canvas()).nodes.map((n) => n.y)).size).toBe(1)
  await drop(page, T('groups.layout'), T('groups.layout.vertical'))
  await expect.poll(async () => new Set((await reel.canvas()).nodes.map((n) => n.x)).size).toBe(1)
  await bar(page).locator('.cr-nt-btn', { hasText: T('selection.copy') }).click()
  await expect.poll(async () => (await reel.canvas()).nodes.length).toBe(6)
  await selectMany(reel, ids)
  await bar(page).locator('.cr-nt-btn', { hasText: T('context.group') }).click()
  await expect.poll(() => types(reel)).toContain('group')
  const group = await groupOf(reel)
  expect((await reel.canvas()).nodes.filter((n) => n.group === group.id).map((n) => n.id).sort()).toEqual([...ids].sort())
  await reel.select(group.id)
  await drop(page, T('groups.layout'), T('groups.layout.grid'))
  await expect(btn(page, 'groups.toBoard')).toBeVisible()
  await btn(page, 'groups.ungroup').click()
  await expect.poll(() => types(reel)).not.toContain('group')
})

test('group run asks first, runs every member, stop asks and cancels held jobs', async ({ reel, page }) => {
  await reel.start()
  const ids = await images(reel, 2, 'a lighthouse')
  await reel.mcp('group_nodes', { ids, name: `run ${reel.tag}` })
  const group = await groupOf(reel)
  const before = await fakeControl({})
  await fakeControl({ hold: [...before.hold, { match: reel.tag }] })
  try {
    await reel.select(group.id)
    await btn(page, 'groups.run').click()
    expect(await answer(page, false)).toContain(T('groups.runConfirm', 2))
    await btn(page, 'groups.run').click()
    await answer(page, true)
    await expect(btn(page, 'groups.stop')).toBeVisible({ timeout: 20000 })
    await btn(page, 'groups.stop').click()
    expect(await answer(page, false)).toBe(T('groups.stopCount', 2))
    await btn(page, 'groups.stop').click()
    await answer(page, true)
    await expect(btn(page, 'groups.run')).toBeVisible({ timeout: 20000 })
    const nodes = (await reel.canvas()).nodes.filter((n) => ids.includes(n.id))
    expect(nodes.every((n) => !n.running && !n.output)).toBe(true)
  } finally {
    const now = await fakeControl({})
    await fakeControl({ hold: now.hold.filter((r) => r.match !== reel.tag) })
  }
  await btn(page, 'groups.run').click()
  await answer(page, true)
  await waitJob(reel.tag, { count: 2, status: ['success'] })
  for (const id of ids) await reel.done(id)
  await reel.select(group.id)
  await expect(btn(page, 'groups.regenerate').or(btn(page, 'groups.run'))).toBeVisible()
  const download = page.waitForEvent('download')
  await bar(page).getByRole('button', { name: T('groups.download') }).click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
})

test('group preset: add to the toolbox, place it from the toolbox, delete it', async ({ reel, page }) => {
  const name = `kit ${reel.tag}`
  try {
    await reel.start()
    const ids = await images(reel, 2, 'a teapot')
    await reel.mcp('group_nodes', { ids, name: `kit group ${reel.tag}` })
    await reel.select((await groupOf(reel)).id)
    await btn(page, 'presets.addMine').click()
    const dialog = page.locator('.cr-preset-dialog')
    await dialog.locator('.cr-preset-field input').first().fill(name)
    await dialog.locator('.cr-preset-add-tag').click()
    await dialog.locator('.cr-preset-tag-input').fill('e2e')
    await dialog.locator('.cr-preset-tag-input').press('Enter')
    await expect(dialog.locator('.cr-preset-tag')).toHaveText('e2e')
    await dialog.locator('textarea').fill('two teapots')
    await dialog.locator('.cr-preset-submit').click()
    await expect(toast(page, 'presets.created')).toBeVisible()
    await expect(btn(page, 'presets.updateMine')).toBeVisible()
    await btn(page, 'presets.updateMine').click()
    await expect(dialog.locator('.cr-preset-card.is-picked')).toContainText(name)
    await dialog.locator('.cr-preset-submit').click()
    await expect(toast(page, 'presets.updated')).toBeVisible()
    const before = (await reel.canvas()).nodes.length
    await page.locator('.cr-toolbar').getByRole('button', { name: T('materials.title'), exact: true }).click()
    await page.locator('.cr-tool-pop .cr-menu-item', { hasText: T('presets.open') }).click()
    const card = page.locator('.cr-preset-panel .cr-preset-card', { hasText: name })
    await card.hover()
    await card.locator('.cr-preset-use').click()
    await expect.poll(async () => (await reel.canvas()).nodes.length).toBe(before + 3)
    await page.locator('.cr-toolbar').getByRole('button', { name: T('materials.title'), exact: true }).click()
    await page.locator('.cr-tool-pop .cr-menu-item', { hasText: T('presets.open') }).click()
    await card.hover()
    await card.locator('.cr-preset-trash').click()
    await answer(page, true)
    await expect(card).toHaveCount(0)
    await expect.poll(async () => (await readItems('templates')).some((x) => x.name === name)).toBe(false)
  } finally {
    await pruneItems('templates', (x) => x.name !== name)
  }
})

test('storyboard group: ratio, grid, numbers, stitch, clear and back to a normal group', async ({ reel, page }) => {
  await reel.start()
  const ids = []
  for (const kind of ['image', 'portrait', 'image']) ids.push((await reel.media(kind)).id)
  await reel.mcp('group_nodes', { ids, name: `board ${reel.tag}` })
  const group = await groupOf(reel)
  await reel.select(group.id)
  await btn(page, 'groups.toBoard').click()
  const ratio = bar(page).locator('.cr-nt-btn', { hasText: /\d+:\d+/ }).first()
  await expect(ratio).toBeVisible()
  await ratio.click()
  await page.locator('.cr-group-menu .cr-menu-item', { hasText: /^1:1$/ }).click()
  await expect(ratio).toContainText('1:1')
  await drop(page, T('board.gridTip'), '3×3')
  await expect(bar(page).locator(`.cr-nt-btn[title="${T('board.gridTip')}"]`)).toContainText(T('board.grid', 3, 3))
  await bar(page).locator(`.cr-nt-btn[title="${T('board.gridTip')}"]`).click()
  await page.locator('.cr-grid-custom').hover()
  await page.locator('.cr-grid-cells button').nth(1).click()
  await expect(bar(page).locator(`.cr-nt-btn[title="${T('board.gridTip')}"]`)).toContainText(T('board.grid', 2, 1))
  await expect.poll(async () => (await reel.canvas()).nodes.filter((n) => n.group === group.id).length).toBe(2)
  await drop(page, T('board.gridTip'), '2×2')
  const numbers = bar(page).locator('.cr-nt-btn', { hasText: T('board.numbers') })
  await numbers.click()
  await expect(numbers).toHaveClass(/is-open/)
  const before = (await reel.canvas()).nodes.length
  await bar(page).locator('.cr-board-res .cr-menu-item', { hasText: '2k' }).evaluate((el) => el.click())
  await expect(toast(page, 'board.stitch.done')).toBeVisible({ timeout: 30000 })
  await expect.poll(async () => (await reel.canvas()).nodes.length).toBe(before + 1)
  const stitched = (await reel.canvas()).nodes.at(-1)
  expect(stitched.output).toMatch(/\/api\/view/)
  await selectMany(reel, [group.id])
  await bar(page).locator('.cr-nt-btn', { hasText: T('board.toNormal') }).evaluate((el) => el.click())
  expect(await answer(page, true)).toBe(T('board.toNormalConfirm'))
  await expect(btn(page, 'groups.toBoard')).toBeVisible()
  await btn(page, 'groups.toBoard').evaluate((el) => el.click())
  await bar(page).locator('.cr-nt-btn', { hasText: T('board.clear') }).evaluate((el) => el.click())
  await answer(page, false)
  expect((await reel.canvas()).nodes.filter((n) => n.group === group.id)).toHaveLength(2)
  await bar(page).locator('.cr-nt-btn', { hasText: T('board.clear') }).evaluate((el) => el.click())
  await answer(page, true)
  await expect.poll(async () => (await reel.canvas()).nodes.filter((n) => n.group === group.id).length).toBe(0)
  await dropProjects(reel.tag)
})

test('convert to storyboard is refused for a mixed group', async ({ reel, page }) => {
  await reel.start()
  const a = await reel.add('image', { prompt: 'a' })
  const b = await reel.add('text', { text: 'b' })
  await reel.mcp('group_nodes', { ids: [a, b] })
  await reel.select((await groupOf(reel)).id)
  await expect(btn(page, 'groups.toBoard')).toHaveAttribute('aria-disabled', 'true')
  await btn(page, 'groups.toBoard').evaluate((el) => el.click())
  await expect(bar(page).locator('.cr-nt-btn', { hasText: T('board.clear') })).toHaveCount(0)
})

test('a link between grouped nodes stays under a node it crosses', async ({ reel, page }) => {
  await reel.start()
  const a = (await reel.media('image', { x: 0, y: 0 })).id
  const c = await reel.add('image', { prompt: `c ${reel.tag}`, x: 1500, y: 0, inputs: [a] })
  const b = (await reel.media('image', { x: 760, y: 40, name: `mid-${reel.tag}` })).id
  await reel.mcp('focus', { ids: [a, b, c] })
  await selectMany(reel, [a, c])
  await bar(page).locator('.cr-nt-btn', { hasText: T('context.group') }).click()
  await expect.poll(() => types(reel)).toContain('group')
  const zs = () => page.evaluate((b) => [document.querySelector(`.react-flow__node[data-id="${b}"]`).style.zIndex, ...[...document.querySelectorAll('.react-flow__edges svg')].map((s) => s.style.zIndex)], b)
  await page.keyboard.press('Escape')
  await expect.poll(zs).toEqual(['0', '0'])
  await reel.select((await groupOf(reel)).id)
  await expect.poll(zs).toEqual(['0', '0'])
})
