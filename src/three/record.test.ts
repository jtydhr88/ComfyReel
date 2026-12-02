import { describe, expect, it } from 'vitest'

import { muxMp4 } from './mp4'
import { encoderConfig } from './record'

describe('encoderConfig', () => {
  it('asks for the original bitrate, which does not grow with the frame rate', () => {
    expect(encoderConfig(1280, 720, 30)).toMatchObject({ codec: 'avc1.64001f', bitrate: 2778000, framerate: 30 })
    expect(encoderConfig(720, 1280, 60)).toMatchObject({ codec: 'avc1.64001f', bitrate: 2778000, framerate: 60 })
  })

  it('picks the lowest level that holds the frame size', () => {
    expect(encoderConfig(1080, 1080, 30).codec).toBe('avc1.640020')
    expect(encoderConfig(1440, 1080, 30).codec).toBe('avc1.640028')
    expect(encoderConfig(640, 360, 30).codec).toBe('avc1.640016')
  })
})

describe('muxMp4', () => {
  it('tags the video BT.709 with the sRGB transfer and limited range right after its decoder setup', async () => {
    const bytes = new Uint8Array(await muxMp4([{ data: new Uint8Array([1, 2, 3]), key: true }], new Uint8Array([1, 100, 0, 31]), 1280, 720, 30).arrayBuffer())
    const text = String.fromCharCode(...bytes)
    const at = text.indexOf('colr')
    expect(at).toBe(text.indexOf('avcC') + 4 + 4 + 4)
    expect(Array.from(bytes.slice(at - 4, at + 15))).toEqual([0, 0, 0, 19, ...Array.from('colrnclx', (c) => c.charCodeAt(0)), 0, 1, 0, 13, 0, 1, 0])
  })
})
