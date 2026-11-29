import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

import { test as base, chromium, expect } from '@playwright/test'

import { CDP, COMFY, COVERAGE, DIST, OUT } from './env.mjs'
import { Reel } from './reel.mjs'

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' }
const APP = new RegExp(`^${COMFY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/comfyreel/(assets/[^?#]+|(\\?[^#]*)?$)`)

const files = new Map()

async function serveBuild(context) {
  await context.route(APP, async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/comfyreel\//, '') || 'index.html'
    try {
      const body = files.get(path) ?? files.set(path, readFileSync(join(DIST, path))).get(path)
      await route.fulfill({ status: 200, body, headers: { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' } })
    } catch {
      await route.continue()
    }
  })
}

export const test = base.extend({
  browser: [async ({}, use) => {
    const browser = await chromium.connectOverCDP(CDP)
    await use(browser)
    await browser.close()
  }, { scope: 'worker' }],
  context: async ({ browser }, use) => {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN', acceptDownloads: true })
    if (DIST) await serveBuild(context)
    await use(context)
    await context.close()
  },
  page: async ({ context }, use, info) => {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e.stack ?? e.message).split('\n').slice(0, 6).join('\n')))
    if (COVERAGE) await page.coverage.startJSCoverage({ resetOnNavigation: false })
    let flushed = !COVERAGE
    page.flushCoverage = async () => {
      if (flushed) return
      flushed = true
      const entries = (await page.coverage.stopJSCoverage()).filter((e) => e.url.includes('/comfyreel/assets/'))
      const dir = join(OUT, 'v8')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${info.testId}.json`), JSON.stringify(entries.map(({ url, functions }) => ({ url, functions }))))
    }
    await use(page)
    await page.flushCoverage()
    if (errors.length) await info.attach('page-errors', { body: errors.join('\n'), contentType: 'text/plain' })
    expect.soft(errors, 'uncaught page errors').toEqual([])
  },
  reel: async ({ page }, use, info) => {
    const reel = new Reel(page, info)
    await use(reel)
    await reel.cleanup()
  },
})

export { expect }
