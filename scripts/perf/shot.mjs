// Screenshot (and optional JS probe) of the open ComfyReel tab: node scripts/perf/shot.mjs <port> <out.png> [url] [expr]
import { writeFileSync } from 'node:fs'

import { openPage, sleep } from './cdp.mjs'

const [port, out, url, expr] = process.argv.slice(2)
const cdp = await openPage(Number(port), url && url !== '-' ? 'about:blank' : '/comfy')
if (url && url !== '-') {
  await cdp.send('Page.navigate', { url })
  await sleep(8000)
}
if (expr) console.log(JSON.stringify(await cdp.evaluate(expr), null, 1))
const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
writeFileSync(out, Buffer.from(data, 'base64'))
cdp.close()
