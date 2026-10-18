import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKS = [
  ['comfyui_controlnet_aux', 'jtydhr88/comfyui_controlnet_aux'],
  ['comfyui-inpaint-nodes', 'Acly/comfyui-inpaint-nodes'],
  ['ComfyUI-VideoHelperSuite', 'Kosinkadink/ComfyUI-VideoHelperSuite'],
  ['ComfyUI-LTXVideo', 'jtydhr88/ComfyUI-LTXVideo'],
  ['ComfyUI-KJNodes', 'jtydhr88/ComfyUI-KJNodes'],
  ['comfyui-kokoro', 'stavsap/comfyui-kokoro'],
  ['ComfyUI-Easy-IndexTTS2', 'jtydhr88/ComfyUI-Easy-IndexTTS2'],
  ['ComfyUI_FL-CosyVoice3', 'jtydhr88/ComfyUI_FL-CosyVoice3'],
  ['ComfyUI-VoxCPM', 'jtydhr88/ComfyUI-VoxCPM'],
  ['comfyui-audio-pitch', 'Takenoko3333/comfyui-audio-pitch'],
  ['ComfyUI-SAM-Audio', 'ethanfel/ComfyUI-SAM-Audio'],
]
const PROTECTED = ['torch', 'torchvision', 'torchaudio', 'transformers', 'numpy', 'protobuf', 'safetensors', 'tokenizers', 'av', 'aiohttp', 'pillow']
const MODULES = {
  cv2: ['opencv-python', 'opencv-python-headless', 'opencv-contrib-python', 'opencv-contrib-python-headless'],
  onnxruntime: ['onnxruntime', 'onnxruntime-gpu', 'onnxruntime-directml', 'onnxruntime-openvino', 'onnxruntime-qnn'],
}
const PIP = /['"]pip['"]\s*,\s*['"]install['"]|-m\s+pip\s+install|pip\.main\(/

const clean = process.argv[2] === '--clean'
const args = clean ? process.argv.slice(3) : process.argv.slice(2)
const source = (clean ? args[1] : args[0]) ?? process.env.PYTHON ?? 'python'
let comfy = dirname(fileURLToPath(import.meta.url))
while (!(existsSync(join(comfy, 'comfy')) && existsSync(join(comfy, 'requirements.txt')))) {
  if (dirname(comfy) === comfy) throw new Error('ComfyUI folder not found above this script')
  comfy = dirname(comfy)
}
const norm = (name) => name.toLowerCase().replace(/[-_.]+/g, '-')
const temp = mkdtempSync(join(tmpdir(), 'node-deps-'))
const run = (python, ...pipArgs) => spawnSync(python, ['-m', 'pip', ...pipArgs], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PIP_CACHE_DIR: clean ? join(resolve(args[0]), 'cache') : process.env.PIP_CACHE_DIR } })
const list = (python) => Object.fromEntries(JSON.parse(run(python, 'list', '--format=json').stdout).map((p) => [norm(p.name), p.version]))

let python = source
let extra = []
if (clean) {
  const venv = resolve(args[0])
  python = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  if (!existsSync(python)) spawnSync(source, ['-m', 'venv', venv], { stdio: 'inherit' })
  run(python, 'install', '--quiet', '--upgrade', 'pip')
  const torch = list(source).torch
  const pin = join(temp, 'torch.txt')
  writeFileSync(pin, `torch==${torch}\n`)
  extra = ['-c', pin]
  const cuda = torch.split('+')[1]
  if (cuda) extra.push('--extra-index-url', `https://download.pytorch.org/whl/${cuda}`)
}

const resolveWith = (files, names = [], flags = []) => run(python, 'install', '--dry-run', '--quiet', '--disable-pip-version-check', '--report', '-', ...flags, ...extra, '-r', join(comfy, 'requirements.txt'), ...files.flatMap((f) => ['-r', f]), ...names)
const versions = (out) => Object.fromEntries(JSON.parse(out).install.map(({ metadata: { name, version } }) => [norm(name), version]))
function resolved(files, names, flags) {
  const res = resolveWith(files, names, flags)
  if (res.status !== 0) throw new Error(`ComfyUI requirements do not resolve:\n${res.stderr}`)
  return versions(res.stdout)
}
const before = clean ? resolved([]) : list(python)
const latest = clean ? resolved([], PROTECTED) : before
const provided = new Set([...Object.keys(clean ? before : resolved([], [], ['--ignore-installed'])), ...PROTECTED])

function checkout(folder, repo) {
  const local = join(comfy, 'custom_nodes', folder)
  if (!clean && existsSync(local)) return [local, 'local']
  const dir = join(temp, folder)
  const res = spawnSync('git', ['-c', 'core.longpaths=true', 'clone', '--quiet', '--depth', '1', `https://github.com/${repo}.git`, dir], { encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`${repo}: ${res.stderr}`)
  return [dir, 'github']
}

const lines = (text) => text.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*/, '').trim()).filter((l) => l && !l.startsWith('-'))
function declared(dir) {
  const req = join(dir, 'requirements.txt')
  const toml = join(dir, 'pyproject.toml')
  const deps = existsSync(toml) && readFileSync(toml, 'utf8').match(/^dependencies\s*=\s*\[([\s\S]*?)\]/m)
  return [
    ...(existsSync(req) ? lines(readFileSync(req, 'utf8')).map((l) => ['requirements.txt', l]) : []),
    ...(deps ? [...deps[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => ['pyproject.toml', m[1].replaceAll('\\"', '"')]) : []),
  ]
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(/[.+-]/).map((p) => parseInt(p, 10) || 0))
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}
function pinned([file, line]) {
  const m = line.match(/^([A-Za-z0-9][\w.-]*)(\[[^\]]*\])?\s*([^;]*)/)
  if (!m || !provided.has(norm(m[1]))) return []
  const name = norm(m[1])
  const spec = m[3].trim()
  const out = /==|~=|<|@/.test(spec) ? [`${file}: ${name} ${spec}`] : []
  for (const [, v] of spec.matchAll(/>=?\s*([\w.]+)/g)) if (latest[name] && newer(v, latest[name])) out.push(`${file}: ${name} >=${v} above ${latest[name]}`)
  return out
}

function runtimePip(dir) {
  const found = []
  for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.py') && !/(^|[\\/])(\.git|tests?|node_modules)[\\/]/.test(f))) {
    readFileSync(join(dir, file), 'utf8').split('\n').forEach((text, i) => {
      const hit = text.match(PIP)
      if (!hit) return
      const tail = text.slice(hit.index + hit[0].length)
      const names = [...tail.matchAll(/['"]([A-Za-z0-9][\w.[\]-]*)['"]/g)].map((m) => m[1]).filter((n) => n !== 'install')
      const where = `${file.replaceAll('\\', '/')}:${i + 1}`
      found.push(names.length || /--upgrade|['"]-U['"]/.test(tail) ? [true, `pip install ${names.join(' ')} at run time (${where})`] : [false, `runs pip (${where})`])
    })
  }
  return found
}

function check(files) {
  const res = resolveWith(files)
  if (res.status !== 0) {
    const errors = res.stderr.split('\n').map((l) => l.trim()).filter((l) => /conflict|requires|ERROR|error:/i.test(l))
    return ['FAIL', errors.slice(0, 6).join(' / ') || res.stderr.trim().split('\n').slice(-3).join(' / '), []]
  }
  const got = Object.entries(versions(res.stdout))
  const broken = got.filter(([name, version]) => PROTECTED.includes(name) && latest[name] !== version).map(([name, version]) => [name, latest[name], version])
  const changes = got.filter(([name, version]) => !PROTECTED.includes(name) && before[name] !== version).map(([name, version]) => [name, before[name], version])
  const other = changes.filter(([, from]) => from)
  const added = changes.filter(([, from]) => !from)
  const text = (items) => items.map(([name, from, to]) => `${name} ${from ?? 'new'} -> ${to}`).join(', ')
  const notes = [broken.length && `protected: ${text(broken)}`, other.length && `changes: ${text(other)}`, added.length && `${added.length} new`].filter(Boolean).join('; ')
  return [broken.length ? 'CONFLICT' : other.length ? 'CHANGES' : 'OK', notes, got.map(([name]) => name)]
}

const report = []
const all = []
const dists = {}
for (const [folder, repo] of PACKS) {
  const [dir, origin] = checkout(folder, repo)
  const deps = declared(dir)
  const req = join(dir, 'requirements.txt')
  const hasReq = deps.some(([file]) => file === 'requirements.txt')
  const [result, notes, installs] = hasReq ? check([req]) : ['OK', 'no requirements.txt', []]
  if (hasReq) all.push(req)
  const brought = new Set([...installs, ...deps.map(([, l]) => norm(l.match(/^[\w.-]+/)?.[0] ?? ''))])
  for (const [module, names] of Object.entries(MODULES)) for (const name of names.filter((n) => brought.has(n))) (dists[module] ??= {})[name] = [...(dists[module]?.[name] ?? []), folder]
  const pips = runtimePip(dir)
  const flags = [...deps.flatMap(pinned), ...pips.filter(([bad]) => bad).map(([, t]) => t)]
  report.push({ folder, repo, origin, result, flags, details: [notes, ...pips.filter(([bad]) => !bad).map(([, t]) => t)].filter(Boolean).join('; ') })
  console.error(`${folder}: ${result}${flags.length ? ', category C' : ''}`)
}
const mixed = []
for (const [module, byName] of Object.entries(dists)) {
  const ranked = Object.entries(byName).sort((a, b) => b[1].length - a[1].length)
  if (ranked.length < 2) continue
  mixed.push(`${module} from ${ranked.map(([name, packs]) => `${name} (${packs.join(', ')})`).join(' and ')}`)
  for (const [name, packs] of ranked.slice(1)) for (const pack of packs) report.find((r) => r.folder === pack).flags.push(`${name} and ${ranked[0][0]} both install ${module}`)
}
const installed = clean ? [] : Object.entries(MODULES).filter(([, names]) => names.filter((n) => before[n]).length > 1).map(([module, names]) => `${module} already installed from ${names.filter((n) => before[n]).join(' and ')}`)
const [result, notes] = check(all)
rmSync(temp, { recursive: true, force: true })
const cell = (text) => text.replaceAll('|', '/')
console.log([
  '| Pack | Requirements | Result | Category C | Details |',
  '|---|---|---|---|---|',
  ...report.map((r) => `| [${r.folder}](https://github.com/${r.repo}) | ${r.origin} | ${r.result} | ${cell(r.flags.join('; ') || 'none')} | ${cell(r.details)} |`),
  `| all packs together | | ${result} | ${cell([...mixed, ...installed].join('; ') || 'none')} | ${cell(notes)} |`,
].join('\n'))
