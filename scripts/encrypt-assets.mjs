import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { encryptAsset } from '../src/platform/assetCipher.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'assets_src/scene3d')
const target = resolve(root, 'assets/scene3d')

if (!existsSync(resolve(source, 'manifest.json'))) {
  console.error(`No plaintext 3D assets at ${source}. Put manifest.json, models/ and animations/ there first.`)
  process.exit(1)
}
await rm(target, { recursive: true, force: true })
const files = (await readdir(source, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
for (const file of files) {
  const out = join(target, relative(source, file))
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, await encryptAsset(await readFile(file)))
}
console.log(`Encrypted ${files.length} files: ${source} -> ${target}`)
