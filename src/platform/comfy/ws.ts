import { uuid } from '../id'

type Handler = (data: any) => void

const handlers = new Map<string, Set<Handler>>()
const RETRY_MS = 2000
let socket: WebSocket | null = null
let retry: ReturnType<typeof setTimeout> | undefined

const CLIENT_KEY = 'comfyreel.clientId'

function clientId(): string {
  try {
    const id = sessionStorage.getItem(CLIENT_KEY) ?? uuid()
    sessionStorage.setItem(CLIENT_KEY, id)
    return id
  } catch {
    return uuid()
  }
}

export const CLIENT_ID = clientId()

function connect() {
  clearTimeout(retry)
  const url = new URL('/ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('clientId', CLIENT_ID)
  socket = new WebSocket(url)
  socket.onmessage = (e) => {
    if (typeof e.data !== 'string') return
    let msg: { type?: string; data?: unknown }
    try { msg = JSON.parse(e.data) } catch { return }
    for (const h of handlers.get(msg.type ?? '') ?? []) h(msg.data)
  }
  socket.onclose = () => {
    socket = null
    retry = setTimeout(connect, RETRY_MS)
  }
}

function disconnect() {
  clearTimeout(retry)
  if (!socket) return
  socket.onclose = null
  socket.close()
  socket = null
}

export const socketState = () => socket?.readyState ?? WebSocket.CLOSED

export function onComfyEvent(type: string, handler: Handler): () => void {
  if (!socket) connect()
  if (!handlers.has(type)) handlers.set(type, new Set())
  handlers.get(type)!.add(handler)
  return () => {
    handlers.get(type)!.delete(handler)
    if ([...handlers.values()].every((set) => !set.size)) disconnect()
  }
}
