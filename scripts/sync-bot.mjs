import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const MANIFEST = join(import.meta.dirname, 'sync-bot.json')
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
const check = process.argv.includes('--check')
const rootArg = process.argv.indexOf('--root')

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 })
const mainRepo = dirname(resolve(ROOT, git(ROOT, 'rev-parse', '--git-common-dir').trim()))
const siblings = rootArg > 0 ? resolve(process.argv[rootArg + 1]) : dirname(mainRepo)
const lf = (text) => text.replaceAll('\r\n', '\n')
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

const rebrand = (text, from) => {
  const to = manifest.brand
  return [[from, to], [from.toLowerCase(), to.toLowerCase()], [from.toUpperCase(), to.toUpperCase()]]
    .reduce((out, [a, b]) => out.replaceAll(a, b), text)
}

let drift = 0
for (const [path, entry] of Object.entries(manifest.files)) {
  const repo = join(siblings, entry.from)
  if (!existsSync(repo)) {
    console.error(`${entry.from} not found at ${repo}; pass --root <folder that holds it>`)
    process.exit(1)
  }
  const upstream = rebrand(lf(git(repo, 'show', `${manifest.ref}:${path}`)), entry.from)
  const local = existsSync(join(ROOT, path)) ? lf(readFileSync(join(ROOT, path), 'utf8')) : ''
  if (upstream === local && entry.sha256 === sha256(local)) continue
  drift++
  if (check) {
    console.error(`${path}: differs from ${entry.from} ${manifest.ref}`)
    continue
  }
  writeFileSync(join(ROOT, path), upstream)
  entry.sha256 = sha256(upstream)
  console.log(`${path}: synced from ${entry.from} ${manifest.ref}`)
}

if (check) {
  if (drift) process.exitCode = 1
  else console.log(`${Object.keys(manifest.files).length} shared files match upstream`)
} else {
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
  if (!drift) console.log('shared files already up to date')
}
