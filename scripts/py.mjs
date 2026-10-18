import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const conda = process.env.CONDA_PREFIX && join(process.env.CONDA_PREFIX, process.platform === 'win32' ? 'python.exe' : 'bin/python')
const python = process.env.PYTHON ?? (conda && existsSync(conda) ? conda : 'python')
const [tool, ...args] = process.argv.slice(2)

if (spawnSync(python, ['-m', tool, '--version'], { stdio: 'ignore' }).status !== 0) {
  console.log(`skipped ${tool}: ${python} has no ${tool} (set PYTHON to the ComfyUI python)`)
  process.exit(0)
}
const { status } = spawnSync(python, ['-m', tool, ...args], { stdio: 'inherit' })
process.exit(status ?? 1)
