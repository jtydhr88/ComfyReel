import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const target = resolve(process.argv[2] ?? resolve(root, 'assets/fonts'))

const GF = 'https://raw.githubusercontent.com/google/fonts/47d54ca1ebb14fd864695f1d39dc734f39017c33'
const gf = (dir, name, font) => ({ url: `${GF}/${dir}/${encodeURIComponent(name)}`, licenseUrl: `${GF}/${dir}/${dir.startsWith('apache/') ? 'LICENSE.txt' : 'OFL.txt'}`, license: dir.startsWith('apache/') ? 'Apache-2.0' : 'OFL-1.1', ...font })

const FONTS = [
  gf('ofl/inter', 'Inter[opsz,wght].ttf', { family: 'Inter', file: 'Inter.ttf', weight: '100 900' }),
  gf('ofl/montserrat', 'Montserrat[wght].ttf', { family: 'Montserrat', file: 'Montserrat.ttf', weight: '100 900' }),
  gf('ofl/oswald', 'Oswald[wght].ttf', { family: 'Oswald', file: 'Oswald.ttf', weight: '200 700' }),
  gf('ofl/bebasneue', 'BebasNeue-Regular.ttf', { family: 'Bebas Neue', file: 'BebasNeue-Regular.ttf' }),
  gf('ofl/anton', 'Anton-Regular.ttf', { family: 'Anton', file: 'Anton-Regular.ttf' }),
  gf('ofl/playfairdisplay', 'PlayfairDisplay[wght].ttf', { family: 'Playfair Display', file: 'PlayfairDisplay.ttf', weight: '400 900' }),
  gf('ofl/lora', 'Lora[wght].ttf', { family: 'Lora', file: 'Lora.ttf', weight: '400 700' }),
  gf('ofl/lobster', 'Lobster-Regular.ttf', { family: 'Lobster', file: 'Lobster-Regular.ttf' }),
  gf('ofl/pacifico', 'Pacifico-Regular.ttf', { family: 'Pacifico', file: 'Pacifico-Regular.ttf' }),
  gf('ofl/caveat', 'Caveat[wght].ttf', { family: 'Caveat', file: 'Caveat.ttf', weight: '400 700' }),
  gf('apache/permanentmarker', 'PermanentMarker-Regular.ttf', { family: 'Permanent Marker', file: 'PermanentMarker-Regular.ttf' }),
  gf('ofl/jetbrainsmono', 'JetBrainsMono[wght].ttf', { family: 'JetBrains Mono', file: 'JetBrainsMono.ttf', weight: '100 800' }),
  gf('ofl/notosanssc', 'NotoSansSC[wght].ttf', { family: 'Noto Sans SC', zh: '思源黑体', file: 'NotoSansSC.ttf', weight: '100 900' }),
  gf('ofl/notoserifsc', 'NotoSerifSC[wght].ttf', { family: 'Noto Serif SC', zh: '思源宋体', file: 'NotoSerifSC.ttf', weight: '200 900' }),
  gf('ofl/notosansjp', 'NotoSansJP[wght].ttf', { family: 'Noto Sans JP', zh: '思源黑体 日文', file: 'NotoSansJP.ttf', weight: '100 900' }),
  {
    family: 'LXGW WenKai Lite', zh: '霞鹜文楷 轻便版', file: 'LXGWWenKaiLite-Regular.ttf', license: 'OFL-1.1',
    url: 'https://github.com/lxgw/LxgwWenkai-Lite/releases/download/v1.530/LXGWWenKaiLite-Regular.ttf',
    licenseUrl: 'https://raw.githubusercontent.com/lxgw/LxgwWenkai-Lite/v1.530/OFL.txt',
  },
  {
    family: 'Smiley Sans', zh: '得意黑', file: 'SmileySans-Oblique.woff2', license: 'OFL-1.1',
    url: 'https://github.com/atelier-anchor/smiley-sans/releases/download/v2.0.1/smiley-sans-v2.0.1.zip', entry: 'SmileySans-Oblique.ttf.woff2',
    licenseUrl: 'https://raw.githubusercontent.com/atelier-anchor/smiley-sans/v2.0.1/LICENSE',
  },
  gf('ofl/zcoolkuaile', 'ZCOOLKuaiLe-Regular.ttf', { family: 'ZCOOL KuaiLe', zh: '站酷快乐体', file: 'ZCOOLKuaiLe-Regular.ttf' }),
  gf('ofl/zcoolxiaowei', 'ZCOOLXiaoWei-Regular.ttf', { family: 'ZCOOL XiaoWei', zh: '站酷小薇体', file: 'ZCOOLXiaoWei-Regular.ttf' }),
  gf('ofl/zcoolqingkehuangyou', 'ZCOOLQingKeHuangYou-Regular.ttf', { family: 'ZCOOL QingKe HuangYou', zh: '站酷庆科黄油体', file: 'ZCOOLQingKeHuangYou-Regular.ttf' }),
  gf('ofl/mashanzheng', 'MaShanZheng-Regular.ttf', { family: 'Ma Shan Zheng', zh: '马善政毛笔楷书', file: 'MaShanZheng-Regular.ttf' }),
  gf('ofl/longcang', 'LongCang-Regular.ttf', { family: 'Long Cang', zh: '龙藏体', file: 'LongCang-Regular.ttf' }),
]

async function download(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function unzip(zip, name) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  for (let i = 0, at = zip.readUInt32LE(end + 16); i < zip.readUInt16LE(end + 10); i++) {
    const nameLen = zip.readUInt16LE(at + 28)
    if (zip.toString('utf8', at + 46, at + 46 + nameLen) === name) {
      const local = zip.readUInt32LE(at + 42)
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20))
      return zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  throw new Error(`${name} not found in zip`)
}

mkdirSync(resolve(target, 'licenses'), { recursive: true })
for (const font of FONTS) {
  const path = resolve(target, font.file)
  if (!existsSync(path)) {
    const data = await download(font.url)
    writeFileSync(path, font.entry ? unzip(data, font.entry) : data)
  }
  writeFileSync(resolve(target, 'licenses', `${font.file.replace(/\.\w+$/, '')}.txt`), await download(font.licenseUrl))
  console.log(`${font.family} (${font.license})`)
}
writeFileSync(resolve(target, 'manifest.json'), JSON.stringify(FONTS.map(({ family, zh, file, weight, license }) => ({ family, zh, file, weight, license })), null, 2))
console.log(`${FONTS.length} fonts in ${target}`)
