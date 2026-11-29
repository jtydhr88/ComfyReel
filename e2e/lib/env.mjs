import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '..', '..')
export const COMFY = (process.env.E2E_COMFY_URL ?? 'http://127.0.0.1:8261').replace(/\/$/, '')
export const FAKE_PORT = Number(process.env.E2E_FAKE_PORT ?? 8262)
export const FAKE = `http://127.0.0.1:${FAKE_PORT}`
export const CDP = process.env.E2E_CDP ?? 'http://127.0.0.1:9361'
export const OUT = resolve(process.env.E2E_OUT ?? join(ROOT, 'e2e', '.out'))
export const DIST = process.env.E2E_DIST ? resolve(process.env.E2E_DIST) : ''
export const COVERAGE = Boolean(DIST)
export const FAKE_LABEL = 'e2e-fake'

const LOCALES = join(ROOT, 'src', 'locales')
const zh = Object.assign({}, ...readdirSync(LOCALES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => JSON.parse(readFileSync(join(LOCALES, d.name, 'zh.json'), 'utf8'))))

export function T(key, ...args) {
  const text = zh[key]
  if (text === undefined) throw new Error(`no zh text for ${key}`)
  return args.length ? text.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? String(args[i]) : m)) : text
}
