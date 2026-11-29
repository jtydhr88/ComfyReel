import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const max = Number(process.argv[2] ?? 500)
const NEAR = 0.9
const ROOTS = ['src', 'api', 'bot', 'nodes', 'tests', 'scripts', 'web', 'e2e', 'tools']
const SOURCE = /\.(tsx?|mjs|js|css|py)$/
const SKIP = /(^|\/)(vendor|__snapshots__|__pycache__|fixtures|node_modules|\.out)(\/|$)/

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
const tops = readdirSync(ROOT, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(ROOT, e.name))
const files = [...ROOTS.flatMap((dir) => walk(join(ROOT, dir))), ...tops]
  .map((file) => relative(ROOT, file).replaceAll('\\', '/'))
  .filter((file) => SOURCE.test(file) && !SKIP.test(file))
  .map((file) => ({ file, lines: readFileSync(join(ROOT, file), 'utf8').trimEnd().split('\n').length }))
  .sort((a, b) => b.lines - a.lines)

const over = files.filter((f) => f.lines > max)
const near = files.filter((f) => f.lines <= max && f.lines > max * NEAR)
for (const f of over) console.warn(`error: ${f.file} has ${f.lines} lines (max ${max})`)
for (const f of near) console.log(`close to the limit: ${f.file} has ${f.lines} lines`)
console.log(`${files.length} source files, largest ${files[0].file} (${files[0].lines}), ${over.length} over ${max} lines`)
if (over.length) process.exitCode = 1
