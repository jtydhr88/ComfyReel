import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { build } from 'vite'

const ROOT = join(import.meta.dirname, '..')
const DIST = join(ROOT, 'dist')
const EDITOR = 'comfyreel.js'
const tmp = mkdtempSync(join(tmpdir(), 'comfyreel-dist-'))
const out = join(tmp, 'dist')
const web = join(tmp, 'web')

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
const files = (dir) => new Set(walk(dir).map((f) => relative(dir, f).replaceAll('\\', '/')))

try {
  await build({ root: ROOT, logLevel: 'error', build: { outDir: out, emptyOutDir: true } })
  await build({ root: ROOT, configFile: join(ROOT, 'vite.editor.config.ts'), logLevel: 'error', build: { outDir: web } })
  const fresh = files(out)
  const committed = files(DIST)
  const missing = [...fresh].filter((f) => !committed.has(f))
  const stale = [...committed].filter((f) => !fresh.has(f))
  const changed = [...fresh].filter((f) => committed.has(f) && !readFileSync(join(out, f)).equals(readFileSync(join(DIST, f))))
  for (const f of missing) console.error(`missing in dist: ${f}`)
  for (const f of stale) console.error(`stale in dist: ${f}`)
  for (const f of changed) console.error(`changed: ${f}`)
  const editor = readFileSync(join(web, EDITOR)).equals(readFileSync(join(ROOT, 'web', EDITOR)))
  if (!editor) console.error(`changed: web/${EDITOR}`)
  if (missing.length || stale.length || changed.length || !editor) {
    console.error('dist/ or web/ is out of date, run npm run build')
    process.exitCode = 1
  } else console.log(`dist/ (${fresh.size} files) and web/${EDITOR} match a fresh build`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
