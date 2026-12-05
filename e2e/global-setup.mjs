import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { createMedia } from '../tools/fake-comfy/media.mjs'
import { startFake } from '../tools/fake-comfy/server.mjs'
import { CDP, COMFY, FAKE, FAKE_LABEL, FAKE_PORT, OUT } from './lib/env.mjs'
import { llmRules } from './lib/fake.mjs'
import { guardLocal } from './lib/guard.mjs'
import { comfy, readPref, writePref } from './lib/reel.mjs'

const INPUTS = {
  'image.png': { kind: 'image', w: 1280, h: 720 },
  'portrait.png': { kind: 'image', w: 768, h: 1152 },
  'video.mp4': { kind: 'video', w: 640, h: 360, fps: 24, frames: 96, seconds: 4, sound: true },
  'silent.mp4': { kind: 'video', w: 640, h: 360, fps: 24, frames: 72, seconds: 3, sound: false },
  'long.mp4': { kind: 'video', w: 320, h: 180, fps: 12, frames: 480, seconds: 40, sound: true },
  'audio.flac': { kind: 'audio', seconds: 6 },
  'speech.flac': { kind: 'audio', seconds: 4, stem: 1 },
}

async function reachable(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok
  } catch {
    return false
  }
}

async function makeInputs() {
  const dir = join(OUT, 'inputs')
  mkdirSync(dir, { recursive: true })
  const media = createMedia(join(OUT, 'work'))
  for (const [name, spec] of Object.entries(INPUTS)) {
    const path = join(dir, name)
    if (!existsSync(path)) await media.make({ ...spec, color: '0x335577', label: { kind: 'e2e input', prompt: name } }, path)
  }
}

async function areaRules() {
  const dir = join(import.meta.dirname, 'llm')
  if (!existsSync(dir)) return []
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()
  return (await Promise.all(files.map((f) => import(pathToFileURL(join(dir, f)).href).then((m) => m.default)))).flat()
}

async function configure() {
  const before = await comfy('/comfyreel/settings')
  const picks = await readPref('toolbar-picks', {})
  const { instances } = await comfy('/comfyreel/instances')
  let fake = instances.find((i) => i.host === '127.0.0.1' && Number(i.port) === FAKE_PORT)
  const added = !fake
  if (!fake) fake = (await comfy('/comfyreel/instances', { method: 'POST', body: { label: FAKE_LABEL, host: '127.0.0.1', port: FAKE_PORT } })).instance
  else if (!fake.enabled) await comfy(`/comfyreel/instances/${fake.id}`, { method: 'PATCH', body: { enabled: true } })
  await comfy('/comfyreel/settings', {
    method: 'PUT',
    body: { 'generation-target': fake.id, 'enable-mcp': true, 'enable-bot': true, 'bot-provider': 'local-llm', 'bot-local-llm-url': `${FAKE}/v1`, 'bot-model-local-llm': '' },
  })
  return async () => {
    const keys = ['generation-target', 'enable-mcp', 'enable-bot', 'bot-provider', 'bot-local-llm-url', 'bot-model-local-llm']
    await comfy('/comfyreel/settings', { method: 'PUT', body: Object.fromEntries(keys.map((k) => [k, before[k]])) }).catch(() => {})
    await writePref('toolbar-picks', picks).catch(() => {})
    if (added) await comfy(`/comfyreel/instances/${fake.id}`, { method: 'DELETE' }).catch(() => {})
  }
}

export default async function globalSetup() {
  if (!(await reachable(`${COMFY}/comfyreel/settings`))) throw new Error(`ComfyUI with ComfyReel is not answering at ${COMFY}; set E2E_COMFY_URL or start it (npm run e2e -- --comfy <ComfyUI main.py>)`)
  if (!(await reachable(`${CDP}/json/version`))) throw new Error(`no Chrome DevTools endpoint at ${CDP}; set E2E_CDP or let npm run e2e start Chrome`)
  await makeInputs()
  const own = (await reachable(`${FAKE}/fake/health`)) ? null : await startFake({ port: FAKE_PORT, host: '127.0.0.1', root: join(OUT, 'fake') })
  await llmRules(await areaRules(), false)
  const restore = process.env.E2E_KEEP_SETTINGS ? async () => {} : await configure()
  if (process.env.E2E_KEEP_SETTINGS) await configure()
  const stopGuard = guardLocal(COMFY, OUT)
  return async () => {
    const caught = stopGuard()
    await restore()
    await own?.close()
    if (!caught.length) return
    console.error(`stopped ${caught.length} job(s) that reached the local ComfyUI instead of the fake target:`)
    for (const c of caught) console.error(`  ${c.time} ${c.id}: ${c.classes.join(', ')}`)
    process.exitCode = 1
  }
}
