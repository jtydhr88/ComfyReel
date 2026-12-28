import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { report } from './coverage.mjs'
import { CDP, COMFY, OUT, ROOT } from './lib/env.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    comfy: { type: 'string' },
    'no-coverage': { type: 'boolean' },
    'no-build': { type: 'boolean' },
    workers: { type: 'string' },
    headed: { type: 'boolean' },
  },
})

const CHROMES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const started = []
const bases = []

async function up(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok
  } catch {
    return false
  }
}

async function waitUp(url, what, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await up(url)) return
    await sleep(500)
  }
  throw new Error(`${what} did not come up at ${url}`)
}

function launch(cmd, args, name) {
  const child = spawn(cmd, args, { stdio: 'ignore', windowsHide: true })
  try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not permitted */ }
  started.push({ child, name })
  return child
}

async function ensureComfy() {
  if (await up(`${COMFY}/comfyreel/settings`)) return
  if (!values.comfy) throw new Error(`no ComfyUI with ComfyReel at ${COMFY}: start one, or pass --comfy <path to ComfyUI main.py>`)
  mkdirSync(OUT, { recursive: true })
  const base = mkdtempSync(join(OUT, 'comfy-'))
  bases.push(base)
  const paths = join(OUT, 'custom-nodes.yaml')
  writeFileSync(paths, JSON.stringify({ e2e: { custom_nodes: dirname(ROOT) } }))
  const port = new URL(COMFY).port || '80'
  const python = process.env.PYTHON ?? 'python'
  launch(python, [
    resolve(values.comfy), '--cpu', '--listen', '0.0.0.0', '--port', port, '--disable-auto-launch', '--base-directory', base,
    '--extra-model-paths-config', paths, '--disable-all-custom-nodes', '--whitelist-custom-nodes', basename(ROOT),
  ], 'ComfyUI')
  await waitUp(`${COMFY}/comfyreel/settings`, 'ComfyUI', 180)
}

async function ensureChrome() {
  if (await up(`${CDP}/json/version`)) return
  const chrome = CHROMES.find((c) => existsSync(c))
  if (!chrome) throw new Error('Chrome not found: set CHROME or E2E_CDP')
  const port = new URL(CDP).port
  const profile = join(OUT, 'chrome')
  if (!existsSync(profile)) {
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'Local State'), JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: '4611686018427387904' } }))
  }
  launch(chrome, [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,BlockInsecurePrivateNetworkRequests', '--window-size=1600,1000',
    ...(values.headed ? [] : ['--headless=new']), 'about:blank',
  ], 'Chrome')
  await waitUp(`${CDP}/json/version`, 'Chrome', 30)
}

function stopStarted() {
  for (const { child } of started.reverse()) {
    if (child.exitCode !== null) continue
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
    else child.kill('SIGTERM')
  }
  for (const base of bases) rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}

async function main() {
  const t0 = Date.now()
  await ensureComfy()
  await ensureChrome()
  const env = { ...process.env }
  const coverage = !values['no-coverage']
  if (coverage) {
    const dist = join(OUT, 'dist')
    if (!values['no-build'] || !existsSync(dist)) {
      const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
      const built = spawnSync(process.execPath, [vite, 'build', '--sourcemap', '--minify', 'false', '--outDir', dist, '--emptyOutDir', '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' })
      if (built.status !== 0) throw new Error('coverage build failed')
    }
    rmSync(join(OUT, 'v8'), { recursive: true, force: true })
    env.E2E_DIST = dist
  }
  const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
  let status = 0
  for (const project of ['shared', 'solo']) {
    const args = [cli, 'test', '-c', join(ROOT, 'e2e', 'playwright.config.mjs'), '--project', project, '--pass-with-no-tests', ...(values.workers ? ['--workers', values.workers] : []), ...positionals]
    const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: { ...env, E2E_RESULTS: `results-${project}.json` } })
    status = Math.max(status, result.status ?? 1)
  }
  if (coverage) {
    const { total, runs } = await report({ dist: env.E2E_DIST })
    console.log(`coverage from ${runs} page runs: statements ${total.statements.pct} %, functions ${total.functions.pct} %, lines ${total.lines.pct} % (${join(OUT, 'coverage', 'report.md')})`)
  }
  console.log(`e2e finished in ${Math.round((Date.now() - t0) / 1000)} s`)
  return status
}

process.on('SIGINT', () => { stopStarted(); process.exit(130) })
main().then((code) => { stopStarted(); process.exit(code) }, (e) => { console.error(e.message); stopStarted(); process.exit(1) })
