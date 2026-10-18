import { api } from '../platform/comfy/api'
import { persisted, useReel } from '../canvas/store'
import { flush, pull } from '../canvas/sync'
import { CLIENT_ID, onComfyEvent } from '../platform/comfy/ws'
import type { Args, Handler } from './command'

const MODULES = import.meta.glob<Handler>(['./commands/*.ts', '!./commands/*.test.ts'], { eager: true, import: 'default' })
const HANDLERS: Record<string, Handler> = Object.fromEntries(Object.entries(MODULES).map(([path, handler]) => [path.slice(11, -3), handler]))

const post = (path: string, body: object) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

const graphJson = () => {
  const { name, nodes, edges } = persisted()
  return JSON.stringify({ name, nodes, edges })
}

async function execute(handler: Handler, args: Args) {
  const before = graphJson()
  const result = await handler(args)
  const changed = graphJson() !== before
  if (changed) await flush()
  return { result, changed }
}

function reload(e: { project: string; client_id: string }) {
  if (e.project === useReel.getState().id && e.client_id !== CLIENT_ID) void pull()
}

export function registerCommandBus() {
  const claim = () => void post('/comfyreel/mcp_client', { client_id: CLIENT_ID, project: useReel.getState().id })
  const visible = () => { if (!document.hidden) claim() }
  claim()
  addEventListener('focus', claim)
  document.addEventListener('visibilitychange', visible)
  const stops = [
    onComfyEvent('status', (d: { sid?: string }) => { if (d?.sid) claim() }),
    onComfyEvent('comfyreel-canvas-changed', reload),
    onComfyEvent('comfyreel-mcp-command', (msg: { id: string; action: string; project: string; args: Args }) => {
      if (msg.project && msg.project !== useReel.getState().id) return
      const handler = HANDLERS[msg.action]
      const reply = (body: object) => post('/comfyreel/mcp_command_result', { command_id: msg.id, ...body })
      if (!handler) return void reply({ ok: false, error: `unknown command ${msg.action}` })
      execute(handler, msg.args ?? {}).then(({ result, changed }) => reply({ ok: true, result, changed }), (e) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }))
    }),
  ]
  return () => {
    removeEventListener('focus', claim)
    document.removeEventListener('visibilitychange', visible)
    for (const stop of stops) stop()
  }
}
