import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import { mergeProcessCovs } from '@bcoe/v8-coverage'
import { createCoverageMap } from '@vitest/istanbul-lib-coverage'
import { parse } from 'acorn'
import convert from 'ast-v8-to-istanbul'

import { DIST, OUT, ROOT } from './lib/env.mjs'

const SRC = join(ROOT, 'src')
const posix = (p) => p.split(sep).join('/')
const own = (file) => file.startsWith(SRC + sep) && !/\.test\.tsx?$|[\\/]__tests__[\\/]|[\\/]locales[\\/]/.test(file) && /\.tsx?$/.test(file)

function loadRuns(dir) {
  const runs = []
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (!name.endsWith('.json')) continue
    const entries = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    runs.push({ result: entries.map((e, i) => ({ scriptId: String(i), url: e.url, functions: e.functions })) })
  }
  return runs
}

const assetOf = (url) => decodeURIComponent(new URL(url).pathname.replace(/^\/comfyreel\//, ''))

async function toIstanbul(dist, scripts) {
  const map = createCoverageMap({})
  const assets = join(dist, 'assets')
  const seen = new Map(scripts.map((s) => [assetOf(s.url), s]))
  for (const name of readdirSync(assets).filter((f) => f.endsWith('.js'))) {
    const rel = `assets/${name}`
    const file = join(assets, name)
    const mapFile = `${file}.map`
    if (!existsSync(mapFile)) continue
    const sourceMap = JSON.parse(readFileSync(mapFile, 'utf8'))
    if (!sourceMap.sources.some((s) => own(join(dirname(file), s)))) continue
    const code = readFileSync(file, 'utf8')
    const script = seen.get(rel)
    const data = await convert({
      code,
      sourceMap,
      ast: parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true }),
      coverage: { url: pathToFileURL(file).href, functions: script?.functions ?? [{ functionName: '', isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: code.length, count: 0 }] }] },
    })
    for (const [path, fc] of Object.entries(data)) if (own(path)) map.merge({ [path]: fc })
  }
  return map
}

const pct = (t) => (t.total ? Math.round((t.covered / t.total) * 1000) / 10 : 100)

function summarize(map) {
  const files = map.files().sort().map((path) => {
    const fc = map.fileCoverageFor(path)
    const s = fc.toSummary()
    const missed = Object.entries(fc.fnMap).filter(([k]) => !fc.f[k]).map(([, fn]) => ({ name: fn.name, line: fn.decl.start.line }))
    return { file: posix(relative(ROOT, path)), statements: s.statements, functions: s.functions, lines: s.lines, branches: s.branches, missed }
  })
  const dirs = new Map()
  for (const f of files) {
    const dir = f.file.split('/').slice(0, 2).join('/')
    const d = dirs.get(dir) ?? { dir, files: 0, untouched: 0, statements: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 }, lines: { total: 0, covered: 0 } }
    d.files++
    if (!f.functions.covered && !f.statements.covered) d.untouched++
    for (const k of ['statements', 'functions', 'lines']) {
      d[k].total += f[k].total
      d[k].covered += f[k].covered
    }
    dirs.set(dir, d)
  }
  const total = map.getCoverageSummary().toJSON()
  return { total, dirs: [...dirs.values()], files }
}

function markdown({ total, dirs, files }, runs) {
  const rows = dirs.map((d) => `| ${d.dir} | ${d.files} | ${d.untouched} | ${pct(d.statements)} % | ${pct(d.functions)} % (${d.functions.covered}/${d.functions.total}) | ${pct(d.lines)} % |`)
  const untouched = files.filter((f) => !f.functions.covered && !f.statements.covered).map((f) => `- ${f.file}`)
  const partial = files.filter((f) => f.missed.length && f.functions.covered).map((f) => `- ${f.file} (${f.functions.covered}/${f.functions.total}): ${f.missed.map((m) => `${m.name || '(anonymous)'}:${m.line}`).join(', ')}`)
  return [
    `# e2e coverage (${runs} page runs)`,
    '',
    `Statements ${total.statements.pct} %, functions ${total.functions.pct} %, lines ${total.lines.pct} %, branches ${total.branches.pct} %.`,
    '',
    '| Directory | Files | Never loaded | Statements | Functions | Lines |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    '## Files with no executed code',
    '',
    ...untouched,
    '',
    '## Never-executed functions in executed files',
    '',
    ...partial,
    '',
  ].join('\n')
}

export async function report({ dist = DIST || join(OUT, 'dist'), out = join(OUT, 'coverage') } = {}) {
  const runs = loadRuns(join(OUT, 'v8'))
  const merged = runs.length ? mergeProcessCovs(runs).result : []
  const map = await toIstanbul(dist, merged)
  const summary = summarize(map)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'coverage-final.json'), JSON.stringify(map.toJSON()))
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1))
  writeFileSync(join(out, 'report.md'), markdown(summary, runs.length))
  return { ...summary, runs: runs.length }
}

if (basename(process.argv[1] ?? '') === 'coverage.mjs') {
  const { total, runs } = await report()
  console.log(`coverage from ${runs} page runs: statements ${total.statements.pct} %, functions ${total.functions.pct} %, lines ${total.lines.pct} % -> ${join(OUT, 'coverage', 'report.md')}`)
}
