import { createHash } from 'node:crypto'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function frame(payload, op = 0x81) {
  const data = Buffer.from(payload)
  const len = data.length
  const head = len < 126 ? Buffer.from([op, len]) : len < 65536 ? Buffer.from([op, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([op, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b })()])
  return Buffer.concat([head, data])
}

export function createSockets() {
  const clients = new Map()

  function accept(req, socket) {
    const key = req.headers['sec-websocket-key']
    if (!key) return socket.destroy()
    const accept = createHash('sha1').update(key + GUID).digest('base64')
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'))
    const id = new URL(req.url, 'http://x').searchParams.get('clientId') || `fake-${Math.random().toString(36).slice(2, 10)}`
    const client = { id, socket }
    clients.set(socket, client)
    let buffered = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      buffered = Buffer.concat([buffered, chunk])
      while (buffered.length >= 2) {
        const op = buffered[0] & 15
        let len = buffered[1] & 127
        let at = 2
        if (len === 126) { len = buffered.readUInt16BE(2); at = 4 }
        else if (len === 127) { len = Number(buffered.readBigUInt64BE(2)); at = 10 }
        const masked = buffered[1] & 128
        const total = at + (masked ? 4 : 0) + len
        if (buffered.length < total) return
        const mask = masked ? buffered.subarray(at, at + 4) : null
        const payload = Buffer.from(buffered.subarray(at + (masked ? 4 : 0), total))
        if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
        buffered = buffered.subarray(total)
        if (op === 8) { socket.end(Buffer.from([0x88, 0])); return }
        if (op === 9) socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload]))
      }
    })
    const drop = () => clients.delete(socket)
    socket.on('close', drop)
    socket.on('error', drop)
    return client
  }

  function send(client, type, data) {
    if (!client.socket.destroyed) client.socket.write(frame(JSON.stringify({ type, data })))
  }

  function broadcast(type, data) {
    for (const client of clients.values()) send(client, type, data)
  }

  // binary frames (latent previews): same framing as text, binary opcode
  function broadcastBytes(data) {
    for (const { socket } of clients.values()) if (!socket.destroyed) socket.write(frame(data, 0x82))
  }

  function closeAll() {
    for (const socket of clients.keys()) socket.destroy()
    clients.clear()
  }

  return { accept, send, broadcast, broadcastBytes, closeAll, count: () => clients.size }
}
