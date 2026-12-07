import { FAKE_PORT, T } from '../lib/env.mjs'
import { nodeOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { pickModel, typePrompt } from '../lib/gen.mjs'
import { comfy, readPref, writePref } from '../lib/reel.mjs'

const openLogo = async (page, key) => {
  await page.locator('.cr-topbar .cr-logo').first().click()
  await page.locator('.cr-zoom-menu button', { hasText: T(key) }).first().click()
}

async function fakeInstance() {
  const { instances } = await comfy('/comfyreel/instances')
  return instances.find((i) => i.host === '127.0.0.1' && Number(i.port) === FAKE_PORT)
}

test('ComfyUI instances: add, disable, enable, pick as target, restore the fake, remove', async ({ reel, page }) => {
  const label = `off-${reel.tag}`
  const { id: fake, label: fakeLabel } = await fakeInstance()
  try {
    await reel.start()
    await openLogo(page, 'instances.menu')
    const dialog = page.locator('.cr-instances')
    await expect(dialog.locator('header b')).toHaveText(T('instances.title'))
    const radios = dialog.getByRole('radiogroup', { name: T('runOn.title') })
    await expect(radios.getByRole('radio', { name: new RegExp(`^${fakeLabel}`) })).toHaveAttribute('aria-checked', 'true')
    const inputs = dialog.locator('.cr-instances-add input')
    await expect(dialog.locator('.cr-instances-foot .cr-nt-apply')).toBeDisabled()
    await inputs.nth(0).fill(label)
    await inputs.nth(1).fill('127.0.0.1')
    await inputs.nth(2).fill('8299')
    await inputs.nth(1).press('Enter')
    const row = dialog.locator('.cr-instances-row', { hasText: label })
    await expect(row).toContainText('127.0.0.1:8299')
    await expect(row).toContainText(T('instances.offline'))
    await row.getByRole('checkbox').click()
    await expect(row).toContainText(T('instances.disabled'))
    await expect(radios.getByRole('radio', { name: new RegExp(label) })).toHaveCount(0)
    await row.getByRole('checkbox').click()
    await expect(row.getByRole('checkbox')).toBeChecked()
    const mine = radios.getByRole('radio', { name: new RegExp(label) })
    await mine.click()
    await expect(mine).toHaveAttribute('aria-checked', 'true')
    const { instances } = await comfy('/comfyreel/instances')
    expect((await comfy('/comfyreel/settings'))['generation-target']).toBe(instances.find((i) => i.label === label).id)
    await radios.getByRole('radio', { name: new RegExp(`^${fakeLabel}`) }).click()
    await expect(radios.getByRole('radio', { name: new RegExp(`^${fakeLabel}`) })).toHaveAttribute('aria-checked', 'true')
    expect((await comfy('/comfyreel/settings'))['generation-target']).toBe(fake)
    await expect(radios.getByRole('radio', { name: T('runOn.auto') })).toHaveAttribute('aria-checked', 'false')
    await dialog.locator('.cr-instances-foot button', { hasText: T('instances.refresh') }).click()
    await row.getByTitle(T('home.delete')).click()
    await expect(row).toHaveCount(0)
    await dialog.locator('header button').click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await comfy('/comfyreel/settings', { method: 'PUT', body: { 'generation-target': fake } })
    const { instances } = await comfy('/comfyreel/instances')
    for (const i of instances.filter((x) => x.label === label)) await comfy(`/comfyreel/instances/${i.id}`, { method: 'DELETE' }).catch(() => {})
  }
})

const graph = (tag) => ({
  1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'DreamShaper_8_pruned.safetensors' }, _meta: { title: 'ckpt' } },
  2: { class_type: 'CLIPTextEncode', inputs: { text: 'x', clip: ['1', 1] }, _meta: { title: '@prompt' } },
  3: { class_type: 'CLIPTextEncode', inputs: { text: `blurry ${tag}`, clip: ['1', 1] }, _meta: { title: 'negative' } },
  4: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 }, _meta: { title: '@size' } },
  5: { class_type: 'KSampler', inputs: { seed: 1, steps: 4, cfg: 2, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
  6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
  7: { class_type: 'SaveImage', inputs: { filename_prefix: 'cw', images: ['6', 0] } },
})

test('custom workflows: reject a graph without markers, upload a t2i graph, use it as a model, remove it', async ({ reel, page }) => {
  const name = `cw-${reel.tag}`
  const tools = 'tool-workflows'
  const saved = await readPref(tools, {})
  try {
    await reel.start()
    await openLogo(page, 'customWorkflows.menu')
    const dialog = page.locator('.cr-workflows')
    await expect(dialog.locator('header b')).toHaveText(T('customWorkflows.title'))
    const row = dialog.locator('.cr-workflows-row', { hasText: T('customWorkflows.action.generate') }).first()
    const upload = async (file, body) => {
      const chooser = page.waitForEvent('filechooser')
      await row.locator(`button[title="${T('customWorkflows.upload')}"]`).click()
      await (await chooser).setFiles({ name: file, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(body)) })
    }
    const bad = graph(reel.tag)
    delete bad[2]._meta
    await upload(`${name}-bad.json`, bad)
    await expect(page.locator('.cr-canvas-toast.is-error')).toContainText('@prompt')
    await upload(`${name}.json`, graph(reel.tag))
    await expect(row.locator('.cr-workflows-file', { hasText: name })).toHaveCount(1)
    const sceneText = dialog.locator('.cr-workflows-route', { hasText: T('customWorkflows.tool.sceneText') })
    await expect(sceneText).not.toContainText(T('customWorkflows.customName', name))
    await sceneText.locator('select').selectOption(`${name}.json`)
    await expect(sceneText).toContainText(T('customWorkflows.customName', name))
    await expect.poll(async () => (await readPref(tools, {})).sceneText ?? null).toBe(`${name}.json`)
    await dialog.locator('header button').click()
    const id = await reel.add('image', { prompt: 'x' })
    await reel.select(id)
    await typePrompt(page, `a glass lighthouse ${reel.tag}`)
    await pickModel(page, name)
    await page.keyboard.press('Escape')
    await reel.generate(id)
    const job = await waitJob(reel.tag)
    expect(nodeOf(job, 'CheckpointLoaderSimple').inputs.ckpt_name).toBe('DreamShaper_8_pruned.safetensors')
    expect(JSON.stringify(nodeOf(job, 'CLIPTextEncode'))).toContain('a glass lighthouse')
    expect(nodeOf(job, 'SaveImage').inputs.filename_prefix).toMatch(/^comfyreel\/cw_[0-9a-f]{12}$/)
    await reel.done(id)
    await openLogo(page, 'customWorkflows.menu')
    await row.locator(`button[title="${T('customWorkflows.delete', name)}"]`).click()
    await page.locator('.cr-ask-dialog').getByRole('button', { name: T('home.delete') }).click()
    await expect(row.locator('.cr-workflows-file', { hasText: name })).toHaveCount(0)
    await expect(sceneText).not.toContainText(name)
    await expect.poll(async () => (await readPref(tools, {})).sceneText ?? null).toBeNull()
  } finally {
    await comfy(`/api/comfyreel/custom-workflows/generate/${encodeURIComponent(`${name}.json`)}`, { method: 'DELETE' })
    await writePref(tools, saved)
  }
})
