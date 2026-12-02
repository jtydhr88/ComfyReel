import { muxMp4, type Bytes, type Sample } from './mp4'

export interface RecordOptions {
  width: number
  height: number
  fps: number
  duration: number
  render: (time: number) => CanvasImageSource | Promise<CanvasImageSource>
  onFrame?: (index: number, total: number, canvas: HTMLCanvasElement) => void
}

/** H.264 levels as [most macroblocks a frame, most bits a second, level_idc]. */
const LEVELS = [
  [99, 64e3, 10], [396, 192e3, 11], [396, 384e3, 12], [396, 768e3, 13], [396, 2e6, 20], [792, 4e6, 21], [1620, 4e6, 22], [1620, 1e7, 30],
  [3600, 1.4e7, 31], [5120, 2e7, 32], [8192, 2e7, 40], [8192, 5e7, 41], [8704, 5e7, 42], [22080, 1.35e8, 50], [36864, 2.4e8, 51], [36864, 2.4e8, 52],
]

/** The original's encoder settings: high quality is twice 3 Mbit/s at 1080p, scaled by pixel count to the power 0.95, the lowest High-profile level that holds it. */
export function encoderConfig(width: number, height: number, fps: number): VideoEncoderConfig {
  const bitrate = Math.ceil((3e6 * ((width * height) / (1920 * 1080)) ** 0.95 * 2) / 1000) * 1000
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = (LEVELS.find(([most, rate]) => blocks <= most && bitrate <= rate) ?? LEVELS.at(-1)!)[2]
  return { codec: `avc1.6400${level.toString(16).padStart(2, '0')}`, width, height, framerate: fps, bitrate, avc: { format: 'avc' } }
}

async function pickConfig(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  const config = encoderConfig(width, height, fps)
  const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }))
  return supported ? config : null
}

export async function canRecord(width = 1280, height = 720, fps = 30): Promise<boolean> {
  return typeof VideoEncoder !== 'undefined' && !!(await pickConfig(width, height, fps))
}

export const frameCount = (duration: number, fps: number) => Math.max(1, Math.ceil(duration * fps))

export async function recordCanvas({ width, height, fps, duration, render, onFrame }: RecordOptions): Promise<Blob> {
  const config = await pickConfig(width, height, fps)
  if (!config) throw new Error('mp4_unsupported')
  const samples: Sample[] = []
  let avcc: Bytes | null = null
  let failure = null as DOMException | null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      samples.push({ data, key: chunk.type === 'key' })
      const description = meta?.decoderConfig?.description
      if (description && !avcc) avcc = (ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description)).slice()
    },
    error: (e) => { failure = e },
  })
  encoder.configure(config)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const total = frameCount(duration, fps)
  const step = 1e6 / fps
  try {
    for (let i = 0; i < total; i++) {
      if (failure) throw failure
      const source = await render(i / fps)
      ctx.fillStyle = '#060608'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(source, 0, 0, width, height)
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * step), duration: Math.round(step) })
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      frame.close()
      onFrame?.(i, total, canvas)
      while (encoder.encodeQueueSize > 4) await new Promise((r) => encoder.addEventListener('dequeue', r, { once: true }))
    }
    await encoder.flush()
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
  if (failure) throw failure
  if (!avcc || samples.length !== total) throw new Error('mp4_encode_failed')
  return muxMp4(samples, avcc, width, height, fps)
}
