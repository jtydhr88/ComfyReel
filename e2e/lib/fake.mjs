import { expect } from '@playwright/test'

import { FAKE } from './env.mjs'

async function call(path, body) {
  const res = await fetch(FAKE + path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`fake ${path}: ${res.status}`)
  return res.json()
}

export const fakeLog = (since = 0) => call(`/fake/log?since=${since}`)
export const fakeControl = (patch) => call('/fake/control', patch)
export const fakeRelease = (id) => call('/fake/release', { id })
export const llmRules = (rules, append = true) => call('/fake/llm/rules', { rules, append })
export const llmLog = (since = 0) => call(`/fake/llm/log?since=${since}`)

export const nodesOf = (job, cls) => Object.entries(job.prompt).filter(([, n]) => n.class_type === cls).map(([id, n]) => ({ id, ...n }))
export const nodeOf = (job, cls) => {
  const [found] = nodesOf(job, cls)
  if (!found) throw new Error(`job ${job.id} has no ${cls}; classes: ${job.classes.join(', ')}`)
  return found
}
export const byTitle = (job, tag) => Object.values(job.prompt).find((n) => (n._meta?.title ?? '').toLowerCase().split(/[\s,]+/).includes(tag.toLowerCase()))

const mentions = (job, token) => JSON.stringify(job.prompt).includes(token)

export const fakeSeq = async () => Math.max(0, ...(await fakeLog()).map((j) => j.seq))

export async function waitJob(token, { timeout = 30000, status = ['success', 'error', 'rejected', 'interrupted'], count = 1, since = 0 } = {}) {
  let found = []
  await expect.poll(async () => {
    found = (await fakeLog(since)).filter((j) => mentions(j, token) && status.includes(j.status))
    return found.length
  }, { timeout, message: `fake job mentioning ${token}` }).toBeGreaterThanOrEqual(count)
  return count === 1 ? found[0] : found
}

