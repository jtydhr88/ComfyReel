import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dirname, '..', 'src')
const LOCALES = join(SRC, 'locales')
const LANGS = ['zh', 'en']
const KIT = join(SRC, 'actionkit', 'locales')
const DOMAINS = ['actions', 'agent', 'audio', 'direction', 'canvas', 'charstudio', 'common', 'custom-workflows', 'd3import', 'defaults', 'director3d', 'fonts', 'generation', 'home', 'image-tools', 'library', 'links', 'motion', 'opening', 'script', 'skills', 'storyboard', 'timeline', 'video-tools']
const verbose = process.argv.includes('--verbose')

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
const rel = (f) => relative(SRC, f).replaceAll('\\', '/')

const errors = []
const defs = { zh: new Map(), en: new Map() }
const load = (file, lang) => {
  for (const [key, text] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
    if (!defs[lang].has(key)) defs[lang].set(key, [])
    defs[lang].get(key).push({ file: rel(file), text })
  }
}
for (const file of walk(LOCALES).filter((f) => f.endsWith('.json'))) {
  const [domain, name] = relative(LOCALES, file).split(/[\\/]/)
  const lang = name?.replace('.json', '')
  if (!DOMAINS.includes(domain) || !LANGS.includes(lang)) {
    errors.push(`${rel(file)}: locale files must be locales/<domain>/{zh,en}.json with a domain from ${DOMAINS.join(', ')}`)
    continue
  }
  load(file, lang)
}
for (const lang of LANGS) load(join(KIT, `${lang}.json`), lang)

const notes = []
for (const lang of LANGS) {
  for (const [key, list] of defs[lang]) {
    if (list.length < 2) continue
    const texts = new Set(list.map((d) => d.text))
    const where = list.map((d) => d.file).join(', ')
    if (texts.size > 1) errors.push(`conflicting ${lang} key ${key}: ${where}`)
    else notes.push(`duplicate ${lang} key ${key}: ${where}`)
  }
}
for (const [a, b] of [['zh', 'en'], ['en', 'zh']]) {
  for (const key of defs[a].keys()) if (!defs[b].has(key)) errors.push(`${key} is in ${a} but not in ${b}`)
}

const code = walk(SRC).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => [rel(f), readFileSync(f, 'utf8')])
const keys = new Set([...defs.zh.keys(), ...defs.en.keys()])
const used = new Set()
const strings = new Set()
const prefixes = []
for (const [file, src] of code) {
  for (const m of src.matchAll(/\bt\(\s*(['"])([^'"]+)\1/g)) {
    used.add(m[2])
    if (!keys.has(m[2])) errors.push(`${file}: t('${m[2]}') has no locale entry`)
  }
  for (const m of src.matchAll(/\bt\(\s*`([^`$]*)\$\{/g)) if (m[1]) prefixes.push(m[1])
  for (const m of src.matchAll(/['"`]([a-zA-Z][\w-]*(?:\.[\w-]+)+)['"`]/g)) strings.add(m[1])
}
const unused = [...keys].filter((k) => !used.has(k) && !strings.has(k) && !prefixes.some((p) => k.startsWith(p)))

console.log(`locales: ${defs.zh.size} zh / ${defs.en.size} en keys, ${used.size} literal keys used, ${prefixes.length} dynamic prefixes`)
console.log(`${notes.length} identical duplicates, ${unused.length} possibly unused keys${verbose ? '' : ' (--verbose lists them)'}`)
if (verbose) for (const line of [...notes, ...unused.map((k) => `possibly unused: ${k}`)]) console.log(`  ${line}`)
for (const line of errors) console.error(`error: ${line}`)
if (errors.length) process.exit(1)
