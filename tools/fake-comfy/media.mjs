import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import { join } from 'node:path'

import { glb } from './glb.mjs'

const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const FFPROBE = process.env.FFPROBE ?? 'ffprobe'
const FONTS = ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf', '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', '/System/Library/Fonts/PingFang.ttc']

function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true })
    try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not permitted */ }
    let out = ''
    let err = ''
    child.stdout.on('data', (b) => { out += b })
    child.stderr.on('data', (b) => { err += b })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-600)}`))))
  })
}

export function createMedia(workDir) {
  mkdirSync(workDir, { recursive: true })
  const font = FONTS.find((f) => existsSync(f))
  const fontName = font ? `font${font.slice(font.lastIndexOf('.'))}` : null
  if (font && !existsSync(join(workDir, fontName))) copyFileSync(font, join(workDir, fontName))
  let seq = 0

  const textFilter = (lines, size, extra = '') => {
    if (!fontName) return ''
    const file = `t${process.pid}_${++seq}.txt`
    writeFileSync(join(workDir, file), lines.filter(Boolean).join('\n'))
    return `,drawtext=fontfile=${fontName}:textfile=${file}:fontcolor=white:fontsize=${size}:borderw=2:bordercolor=black@0.6:line_spacing=6:x=(w-text_w)/2:y=(h-text_h)/2${extra}`
  }

  function lines(spec) {
    const { label = {} } = spec
    const words = String(label.prompt ?? '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ').slice(0, 60)
    const size = spec.kind === 'video' ? `${spec.w}x${spec.h} ${spec.frames}f @${spec.fps}fps ${spec.seconds.toFixed(2)}s` : `${spec.w}x${spec.h}${spec.alpha ? ' RGBA' : ''}`
    return ['FAKE ' + (label.kind ?? ''), label.model, size, words && `"${words}"`]
  }

  async function image(spec, path) {
    const { w, h, color, style, alpha, source, index = 0 } = spec
    const font = Math.max(10, Math.round(Math.min(w, h) / 22))
    let src
    if (style === 'mask') {
      const x = index % 2 ? 'iw*0.55' : 'iw*0.15'
      src = `color=c=black:s=${w}x${h},drawbox=x=${x}:y=ih*0.2:w=iw*0.3:h=ih*0.6:color=white:t=fill`
    } else if (style === 'depth' || style === 'pose') {
      src = `gradients=s=${w}x${h}:c0=white:c1=black:x0=0:y0=0:x1=0:y1=${h}:nb_colors=2,format=rgb24`
    } else if (alpha && source && index > 0) {
      // a layer of a split: one region of the source picture on transparency, a different region for each layer
      const bx = Math.round(w * (0.05 + 0.3 * ((index - 1) % 3)))
      const [bw, bh, by] = [Math.round(w * 0.25), Math.round(h * 0.5), Math.round(h * 0.25)]
      const graph = `color=c=black@0.0:s=${w}x${h},format=rgba[bg];[0:v]scale=${w}:${h},format=rgba,crop=${bw}:${bh}:${bx}:${by}[cut];[bg][cut]overlay=${bx}:${by}`
      await run(FFMPEG, ['-v', 'error', '-y', '-i', source, '-filter_complex', graph, '-frames:v', '1', '-threads', '2', path], workDir)
      return
    } else if (alpha) {
      src = `color=c=black@0.0:s=${w}x${h},format=rgba,drawbox=x=iw*0.2:y=ih*0.2:w=iw*0.6:h=ih*0.6:color=${color}@1.0:t=fill${textFilter(lines(spec), font)}`
    } else {
      src = `color=c=${color}:s=${w}x${h}${textFilter(lines(spec), font)}`
    }
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-frames:v', '1', '-threads', '2', path], workDir)
  }

  async function video(spec, path) {
    const { w, h, fps, frames, seconds, color, sound, style } = spec
    const font = Math.max(10, Math.round(Math.min(w, h) / 22))
    const base = style === 'depth' || style === 'pose' ? `gradients=s=${w}x${h}:r=${fps}:c0=white:c1=black:x0=0:y0=0:x1=0:y1=${h}:nb_colors=2:speed=0.02` : `color=c=${color}:s=${w}x${h}:r=${fps}`
    const counter = fontName ? `,drawtext=fontfile=${fontName}:text='%{n}':fontcolor=white:fontsize=${font}:x=12:y=12` : ''
    const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${base}${textFilter(lines(spec), font)}${counter},format=yuv420p`]
    if (sound) args.push('-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=48000:duration=${seconds.toFixed(3)}`)
    args.push('-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'stillimage', '-threads', '2')
    if (sound) args.push('-af', 'volume=0.05', '-c:a', 'aac', '-b:a', '64k')
    args.push('-movflags', '+faststart', path)
    await run(FFMPEG, args, workDir)
  }

  async function audio(spec, path) {
    const freq = 220 + 110 * (spec.stem ?? spec.index ?? 0)
    // about -30 dBFS: quiet, yet clearly not silence, which the app refuses as a voice-clone demo
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:sample_rate=44100:duration=${Number(spec.seconds).toFixed(3)}`, '-af', 'volume=0.3', '-c:a', 'flac', path], workDir)
  }

  async function make(spec, path) {
    if (spec.kind === 'image') return image(spec, path)
    if (spec.kind === 'video') return video(spec, path)
    if (spec.kind === 'audio') return audio(spec, path)
    if (spec.kind === 'glb') return writeFileSync(path, glb({ skinned: spec.skinned, animated: spec.animated }))
    throw new Error(`unknown placeholder kind ${spec.kind}`)
  }

  return { make }
}

export async function probe(path) {
  const raw = await run(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path])
  const info = JSON.parse(raw)
  const v = info.streams.find((s) => s.codec_type === 'video')
  const a = info.streams.find((s) => s.codec_type === 'audio')
  const seconds = Number(info.format?.duration ?? v?.duration ?? a?.duration ?? 0)
  if (!v) return { seconds }
  const [num, den] = String(v.avg_frame_rate || v.r_frame_rate || '24/1').split('/').map(Number)
  const fps = den ? num / den : 24
  const still = !seconds || /png|mjpeg|webp|bmp|gif/.test(v.codec_name) && !(Number(v.nb_frames) > 1)
  if (still) return { w: v.width, h: v.height, n: 1, alpha: /^(rgba|bgra|argb|abgr|ya8|ya16|yuva|gbrap)/.test(v.pix_fmt ?? '') }
  const n = Number(v.nb_frames) || Math.round(seconds * fps)
  return { w: v.width, h: v.height, n, fps: Math.round(fps * 1000) / 1000, seconds, sound: Boolean(a) }
}
