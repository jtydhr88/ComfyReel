import { T } from '../lib/env.mjs'
import { fakeControl, fakeRelease, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'

test.describe.configure({ mode: 'serial' })

test('a failed job shows its error on the node, then a retry succeeds', async ({ reel, page }) => {
  await reel.start()
  const id = await reel.add('image', { prompt: `a broken render ${reel.tag}`, model: 'z-image-turbo' })
  await fakeControl({ fail: [{ match: reel.tag, message: 'fake out of memory', once: true }] })
  await reel.generate(id)
  const failed = await waitJob(reel.tag)
  expect(failed.status).toBe('error')
  await expect.poll(async () => (await reel.mcp('wait_nodes', { ids: [id], timeout_s: 5 })).nodes[0].error ?? '').toContain('fake out of memory')
  // the node shows a short line naming the machine; the machine's own text is under Details
  await expect(reel.node(id)).toContainText(T('fail.backend', 'e2e-fake'))
  await reel.node(id).getByRole('button', { name: T('fail.details') }).click()
  await expect(reel.node(id).locator('.cr-fail-raw')).toContainText('fake out of memory')
  await reel.generate(id)
  const done = await reel.done(id)
  expect(done.outputs.length).toBe(1)
})

test('stopping a running job interrupts it on the target', async ({ reel, page }) => {
  await reel.start()
  const id = await reel.add('image', { prompt: `a long render ${reel.tag}`, model: 'z-image-turbo' })
  await fakeControl({ hold: [{ match: reel.tag }] })
  try {
    await reel.generate(id)
    await expect(page.locator('.cr-gen-go.is-running')).toBeVisible()
    await page.locator('.cr-gen-go.is-running').click()
    const confirm = page.getByRole('button', { name: T('job.cancelStop'), exact: true })
    if (await confirm.isVisible().catch(() => false)) await confirm.click()
    const job = await waitJob(reel.tag, { status: ['interrupted', 'deleted'] })
    expect(['interrupted', 'deleted']).toContain(job.status)
    await expect.poll(async () => (await reel.mcp('wait_nodes', { ids: [id], timeout_s: 2 })).nodes[0].status).not.toBe('running')
  } finally {
    await fakeControl({ hold: [] })
    await fakeRelease()
  }
})

test('a workflow the target rejects reports the node and input', async ({ reel }) => {
  await reel.start()
  const id = await reel.add('image', { prompt: `zero steps ${reel.tag}`, settings: { steps: 0 } })
  await reel.generate(id)
  const job = await waitJob(reel.tag, { status: ['rejected'] })
  expect(job.error.error.type).toBe('prompt_outputs_failed_validation')
  await expect.poll(async () => (await reel.info(id)).error ?? '').toMatch(/KSampler|smaller than min/)
})
