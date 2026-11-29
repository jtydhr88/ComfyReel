import { describe, expect, it } from 'vitest'

import { parseFrame } from './binary'

const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return [...b] }
const frame = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...p])).buffer
const text = (s: string) => new TextEncoder().encode(s)

describe('parseFrame', () => {
  it('reads a legacy preview: image type, then the image', async () => {
    const p = parseFrame(frame(u32(1), u32(2), [9, 8, 7]))!
    expect(p.promptId).toBeUndefined()
    expect(p.blob.type).toBe('image/png')
    expect([...new Uint8Array(await p.blob.arrayBuffer())]).toEqual([9, 8, 7])
    expect(parseFrame(frame(u32(1), u32(1), [1]))!.blob.type).toBe('image/jpeg')
  })

  it('reads a preview with metadata and keeps its prompt id', async () => {
    const meta = text(JSON.stringify({ node_id: '3', prompt_id: 'abc', image_type: 'image/webp' }))
    const p = parseFrame(frame(u32(4), u32(meta.length), meta, [5, 6]))!
    expect(p.promptId).toBe('abc')
    expect(p.blob.type).toBe('image/webp')
    expect([...new Uint8Array(await p.blob.arrayBuffer())]).toEqual([5, 6])
  })

  it('ignores other events and broken frames', () => {
    expect(parseFrame(frame(u32(3), u32(0), text('hi')))).toBeNull()
    expect(parseFrame(frame(u32(1)))).toBeNull()
    expect(parseFrame(frame(u32(4), u32(50), text('{}')))).toBeNull()
    expect(parseFrame(frame(u32(4), u32(3), text('{x}')))).toBeNull()
  })
})
