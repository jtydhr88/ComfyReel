import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const SOFT = 160
const max = Number(process.argv[2] ?? 200)

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
const lines = walk(join(ROOT, 'src'))
  .filter((f) => /\.tsx?$/.test(f))
  .flatMap((f) => readFileSync(f, 'utf8').split('\n').map((text, i) => ({ at: `${relative(ROOT, f).replaceAll('\\', '/')}:${i + 1}`, length: [...text.trimEnd()].length })))

const over = lines.filter((l) => l.length > max).sort((a, b) => b.length - a.length)
for (const l of over) console.warn(`error: ${l.at} is ${l.length} characters (max ${max})`)
console.log(`${lines.filter((l) => l.length > SOFT).length} lines over ${SOFT} characters, ${over.length} over ${max}`)
if (over.length) process.exitCode = 1
