import { cpSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(process.argv[2] ?? resolve(root, '../ComfyTV/assets_src/scene3d'))
const target = resolve(root, 'assets/scene3d')

if (!existsSync(resolve(source, 'manifest.json'))) {
  console.error(`No scene3d assets at ${source}. Pass the folder that holds manifest.json.`)
  process.exit(1)
}
cpSync(source, target, { recursive: true })
console.log(`Copied ${source} -> ${target}`)
