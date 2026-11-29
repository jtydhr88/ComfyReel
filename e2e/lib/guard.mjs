import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const LOCAL_ONLY = /^ComfyReel/

async function post(base, path, body) {
  await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
}

export function guardLocal(base, out) {
  const caught = []
  mkdirSync(out, { recursive: true })
  const check = async () => {
    const queue = await fetch(`${base}/queue`).then((r) => r.json()).catch(() => null)
    if (!queue) return
    for (const item of [...queue.queue_running, ...queue.queue_pending]) {
      const classes = [...new Set(Object.values(item[2] ?? {}).map((n) => n.class_type))]
      if (classes.every((c) => LOCAL_ONLY.test(c))) continue
      await post(base, '/queue', { delete: [item[1]] })
      await post(base, '/interrupt', { prompt_id: item[1] })
      if (caught.some((c) => c.id === item[1])) continue
      const entry = { time: new Date().toISOString(), id: item[1], classes }
      caught.push(entry)
      appendFileSync(join(out, 'local-jobs.jsonl'), `${JSON.stringify(entry)}\n`)
    }
  }
  const timer = setInterval(() => void check(), 750)
  return () => {
    clearInterval(timer)
    return caught
  }
}
