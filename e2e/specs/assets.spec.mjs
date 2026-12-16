import { input, pick, rightClick } from '../lib/canvas.mjs'
import { T } from '../lib/env.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { comfy, pruneItems, readItems } from '../lib/reel.mjs'

test.describe.configure({ mode: 'serial' })

const tip = (root, text) => root.locator(`[title="${text}"], [data-tip="${text}"]`).first()

const assetFolders = async () => (await comfy('/api/comfyreel/folders?scope=assets')).folders

async function clearAssets(tag) {
  await pruneItems('media-assets', (a) => !!tag && !a.name.includes(tag))
  for (const f of (await assetFolders()).filter((x) => !x.parent && (!tag || x.name.includes(tag)))) await comfy(`/api/comfyreel/folders/${f.id}`, { method: 'DELETE' })
}

async function openDrawer(page) {
  await page.getByRole('button', { name: T('controls.assets') }).click()
  await page.locator('.cr-drawer-tabs button', { hasText: T('assets.tab.assets') }).click()
  return page.locator('.cr-drawer')
}

const row = (drawer, name) => drawer.locator('.cr-asset-row', { hasText: name }).first()

async function more(page, drawer, name, item) {
  await row(drawer, name).hover()
  await tip(row(drawer, name), T('massets.moreActions')).click()
  await page.locator('.cr-lib-menu button', { hasText: item }).first().click()
}

async function seed(reel, names, extra = {}) {
  const { url } = await reel.upload('image')
  const items = names.map((name, i) => ({ id: name, name, type: 'other', cover: url, items: [{ type: 'image', data: { name, outputs: [url], prompt: `a ${name}` }, addedAt: 1 }], created: Date.now() + i, ...extra }))
  await comfy('/api/comfyreel/media-assets', { method: 'POST', body: { items } })
  return url
}

test('asset drawer: default categories, upload into a folder, save a node, preview and add it to the canvas', async ({ reel, page }) => {
  await clearAssets()
  await reel.start()
  const drawer = await openDrawer(page)
  await expect(drawer.locator('.cr-asset-empty')).toContainText(T('massets.noResource'))
  await drawer.locator('.cr-asset-empty button', { hasText: T('massets.createDefaults') }).click()
  const names = ['character', 'scene', 'prop', 'style', 'audio'].map((x) => T(`massets.type.${x}`))
  await expect(drawer.locator('.cr-asset-row .cr-tree-name')).toHaveText([...names].reverse())
  const folders = await assetFolders()
  expect(folders.map((f) => [f.name, f.parent])).toEqual(names.map((n) => [n, null]))

  await tip(drawer, T('massets.create')).click()
  await page.locator('.cr-lib-menu button', { hasText: T('massets.uploadTitle') }).click()
  const dialog = page.locator('.cr-save-asset')
  const chooser = page.waitForEvent('filechooser')
  await dialog.locator('.cr-asset-add').click()
  await (await chooser).setFiles(input('portrait.png'))
  await expect(dialog.locator('.cr-asset-upload img')).toBeVisible()
  await dialog.locator('.cr-asset-name input').fill(`up-${reel.tag}`)
  await dialog.locator('.cr-asset-select').first().click()
  await page.locator('.cr-asset-drop .cr-asset-folder-name', { hasText: names[0] }).click()
  await dialog.locator('.is-primary').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await readItems('media-assets')).map((a) => [a.name, a.folder])).toEqual([[`up-${reel.tag}`, folders[0].id]])
  await row(drawer, names[0]).locator('.cr-tree-main').click()
  await expect(row(drawer, `up-${reel.tag}`)).toBeVisible()

  const image = await reel.media('image', { name: `fox-${reel.tag}` })
  await rightClick(reel, image.id)
  await pick(page, T('context.saveAsset'))
  await dialog.locator('.is-primary').click()
  await expect(dialog).toHaveCount(0)
  await expect(drawer.locator('.cr-tree > div').first()).toContainText(`fox-${reel.tag}`)
  await row(drawer, `fox-${reel.tag}`).locator('.cr-tree-main').click()
  const pop = page.locator('.cr-asset-pop')
  await expect(pop.locator('.cr-asset-pop-name')).toHaveText(`fox-${reel.tag}`)
  await expect(pop.locator('.cr-asset-info')).toContainText(T('massets.createdAt'))
  const before = (await reel.canvas()).nodes
  await pop.locator('footer button', { hasText: T('massets.toCanvas') }).click()
  const added = await reel.added(before)
  expect([added.type, added.output, added.id === image.id]).toEqual(['image', image.url, false])
  await expect(pop).toHaveCount(0)
  for (const f of folders) await comfy(`/api/comfyreel/folders/${f.id}`, { method: 'DELETE' })
  await clearAssets(reel.tag)
})

test('asset drawer: rename, move, tag, filter, search, drag onto the canvas and delete', async ({ reel, page }) => {
  await reel.start()
  const box = (await comfy('/api/comfyreel/folders', { method: 'POST', body: { scope: 'assets', name: `box-${reel.tag}`, root: null, parent: null } })).id
  const url = await seed(reel, [`cat-${reel.tag}`, `dog-${reel.tag}`])
  const drawer = await openDrawer(page)
  const asset = async (id) => (await readItems('media-assets')).find((a) => a.id === id)

  await row(drawer, `cat-${reel.tag}`).locator('.cr-tree-name').dblclick()
  await drawer.locator('.cr-tree-rename').fill(`kitty-${reel.tag}`)
  await drawer.locator('.cr-tree-rename').press('Enter')
  await expect.poll(async () => (await asset(`cat-${reel.tag}`)).name).toBe(`kitty-${reel.tag}`)

  await more(page, drawer, `kitty-${reel.tag}`, T('massets.moveTo'))
  await page.locator('.cr-lib-menu button', { hasText: `box-${reel.tag}` }).click()
  await expect.poll(async () => (await asset(`cat-${reel.tag}`)).folder).toBe(box)

  await row(drawer, `box-${reel.tag}`).locator('.cr-tree-main').click()
  await more(page, drawer, `kitty-${reel.tag}`, T('massets.setTags'))
  await page.locator('.cr-lib-menu button', { hasText: T('massets.type.scene') }).click()
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await asset(`cat-${reel.tag}`)).tags).toEqual(['scene'])

  await tip(drawer, T('massets.filter')).click()
  await page.locator('.cr-lib-filter .cr-lib-chips button', { hasText: T('massets.type.scene') }).click()
  await page.locator('.cr-lib-filter footer .is-primary').click()
  await expect(drawer.locator('.cr-asset-row', { hasText: reel.tag })).toHaveCount(1)
  await expect(row(drawer, `kitty-${reel.tag}`)).toContainText(`box-${reel.tag}`)
  await tip(drawer, T('massets.filter')).click()
  await page.locator('.cr-lib-filter header button').click()
  await page.locator('.cr-lib-filter footer .is-primary').click()

  await tip(drawer, T('massets.search')).click()
  await drawer.locator('.cr-drawer-search input').fill(`dog-${reel.tag}`)
  await expect(drawer.locator('.cr-asset-row', { hasText: reel.tag })).toHaveCount(1)
  const before = (await reel.canvas()).nodes
  const pane = page.locator('.react-flow__pane')
  const area = await pane.boundingBox()
  await row(drawer, `dog-${reel.tag}`).locator('.cr-tree-main').dragTo(pane, { targetPosition: { x: area.width * 0.9, y: area.height * 0.15 } })
  const dropped = await reel.added(before)
  expect([dropped.type, dropped.output]).toEqual(['image', url])
  await drawer.locator('.cr-drawer-search button').click()

  await more(page, drawer, `dog-${reel.tag}`, T('massets.delete'))
  await expect(page.locator('.cr-ask-dialog p')).toHaveText(T('massets.deleteAsk', `dog-${reel.tag}`))
  await page.getByRole('button', { name: T('massets.delete'), exact: true }).last().click()
  await expect.poll(async () => !!(await asset(`dog-${reel.tag}`))).toBe(false)
  await clearAssets(reel.tag)
})

test('asset drawer: a whole folder sent from batch mode lands in a group named after it', async ({ reel, page }) => {
  await reel.start()
  const box = (await comfy('/api/comfyreel/folders', { method: 'POST', body: { scope: 'assets', name: `set-${reel.tag}`, root: null, parent: null } })).id
  await seed(reel, ['a', 'b', 'c'].map((x) => `${x}-${reel.tag}`), { folder: box })
  const drawer = await openDrawer(page)
  await tip(drawer, T('massets.batch')).click()
  await row(drawer, `set-${reel.tag}`).locator('.cr-lib-pick').click()
  const bar = drawer.locator('.cr-lib-batch')
  await expect(bar).toContainText(T('massets.selectedCount', 4))
  const before = (await reel.canvas()).nodes
  await tip(bar, T('massets.addTo')).click()
  await page.locator('.cr-lib-menu button', { hasText: T('massets.toCanvas') }).click()
  const added = await reel.added(before, 4)
  const group = added.find((n) => n.type === 'group')
  expect(group.name).toBe(`set-${reel.tag}`)
  expect(added.filter((n) => n.type === 'image')).toHaveLength(3)
  await clearAssets(reel.tag)
})

test('asset library dialog: my saved assets show the same assets, open one and add it from the detail view', async ({ reel, page }) => {
  await reel.start()
  const url = await seed(reel, [`one-${reel.tag}`, `two-${reel.tag}`])
  const drawer = await openDrawer(page)
  await drawer.locator('.cr-asset-manage').click()
  const dialog = page.locator('.cr-libdlg')
  await expect(dialog.locator('.cr-libdlg-nav button[aria-pressed="true"]')).toHaveText(T('massets.saved'))
  await expect(dialog.locator('.cr-assetgrid-card', { hasText: reel.tag }).locator('p')).toHaveText([`two-${reel.tag}`, `one-${reel.tag}`])
  await dialog.locator('.cr-assetgrid-card', { hasText: `one-${reel.tag}` }).locator('.cr-assetgrid-face').click()
  const detail = page.locator('.cr-asset-detail')
  await expect(detail.locator('figcaption b')).toHaveText(`one-${reel.tag}`)
  await detail.locator('.cr-lightbox-step.is-prev').click()
  await expect(detail.locator('figcaption b')).toHaveText(`two-${reel.tag}`)
  const before = (await reel.canvas()).nodes
  await detail.locator('figcaption button', { hasText: T('massets.toCanvas') }).click()
  const added = await reel.added(before)
  expect([added.type, added.output]).toEqual(['image', url])
  await expect(dialog).toHaveCount(0)
  await clearAssets(reel.tag)
})
