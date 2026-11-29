import { annotated, type PromptGraph } from './api'

type Ref = [string, number]

export interface ClipOptions {
  /** First frame to read, in frames of the clip or, with `rate`, in frames at that rate. */
  from?: number
  /** Frames to read from `from`; all to the end when left out. */
  count?: number
  /** Frames a second to read the clip at: frames are repeated or dropped so it keeps its length. */
  rate?: number
  /** Width and height to scale the frames to, cropped at the centre to keep their shape. */
  size?: [number, number]
}

/** What a loaded clip gives a graph: its frames, its sound (for the frames read) and its frame rate. */
export interface Clip { frames: Ref; audio: Ref; fps: Ref | number }

/**
 * A video file read into a graph with ComfyUI's own nodes: `key` loads it, `${key}w` cuts the frames asked for, `${key}c` splits it
 * into frames, sound and frame rate, `${key}r` reads it at another rate and `${key}n` keeps exactly `count` frames, `${key}s` scales them.
 */
export function loadClip(g: PromptGraph, key: string, video: string, { from = 0, count, rate, size }: ClipOptions = {}): Clip {
  g[key] = { class_type: 'LoadVideo', inputs: { file: annotated(video) } }
  let clip: Ref = [key, 0]
  if (rate && (from || count)) {
    g[`${key}w`] = { class_type: 'Video Slice', inputs: { video: clip, start_time: from / rate, duration: count ? count / rate : 0, strict_duration: false } }
    clip = [`${key}w`, 0]
  } else if (count) {
    g[`${key}w`] = { class_type: 'VideoTemporalCrop', inputs: { video: clip, start_frame: from, length: count } }
    clip = [`${key}w`, 0]
  }
  g[`${key}c`] = { class_type: 'GetVideoComponents', inputs: { video: clip } }
  let frames: Ref = [`${key}c`, 0]
  if (rate) {
    g[`${key}r`] = { class_type: 'ComfyReelFrameRate', inputs: { images: frames, fps: [`${key}c`, 2], rate } }
    frames = [`${key}r`, 0]
    if (count) {
      g[`${key}n`] = { class_type: 'ImageFromBatch', inputs: { image: frames, batch_index: 0, length: count } }
      frames = [`${key}n`, 0]
    }
  }
  if (size) {
    g[`${key}s`] = { class_type: 'ImageScale', inputs: { image: frames, upscale_method: 'lanczos', width: size[0], height: size[1], crop: 'center' } }
    frames = [`${key}s`, 0]
  }
  return { frames, audio: [`${key}c`, 1], fps: rate ?? [`${key}c`, 2] }
}
