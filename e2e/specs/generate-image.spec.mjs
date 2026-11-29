import { byTitle, nodeOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'

test('text to image with Qwen Image 2.1', async ({ reel }) => {
  await reel.start()
  const id = await reel.add('image', { prompt: `a red fox in snow ${reel.tag}`, settings: { ratio: '16:9', resolution: '2K', count: 1 } })
  await reel.generate(id)
  const job = await waitJob(reel.tag)
  expect(job.status).toBe('success')
  const latent = byTitle(job, '@latent')
  expect(latent.inputs.width / latent.inputs.height).toBeCloseTo(16 / 9, 1)
  expect(Math.max(latent.inputs.width, latent.inputs.height)).toBeGreaterThan(1800)
  expect(byTitle(job, '@prompt').inputs.prompt).toContain(reel.tag)
  expect(nodeOf(job, 'SaveImage').inputs.filename_prefix).toMatch(/^comfyreel\//)
  const done = await reel.done(id)
  expect(done.outputs[0]).toMatch(/\/api\/view\?/)
})
