import { evaluate } from './expr.mjs'

export const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && Number.isInteger(v[1])

const MEDIA_INPUTS = [
  'latent_image', 'samples', 'latents', 'latent', 'video_latent', 'av_latent', 'images', 'image', 'pixels', 'video', 'input',
  'image1', 'destination', 'image_target', 'source', 'control_video', 'mask', 'audio', 'audio1', 'mesh', 'pose_data',
  'on_true', 'on_false', 'positive',
]
const SPEECH = new Set(['KokoroGenerator', 'FL_CosyVoice3_ZeroShot', 'FL_CosyVoice3_Instruct2', 'easy indexTTSGenerateSimple', 'VoxCPM_TTS'])
const MASKS = new Set(['SAM3_Detect', 'RemoveBackground', 'SAM3_TrackToMask', 'ImageToMask', 'LoadImageMask', 'GrowMask', 'InvertMask', 'MaskComposite', 'BatchMasksNode'])
const DEPTH = new Set(['DepthAnythingV2Preprocessor'])
const POSE = new Set(['DWPreprocessor'])

export function annotatedFiles(graph) {
  const found = new Set()
  const walk = (v) => {
    if (typeof v === 'string') {
      if (/ \[(input|output|temp)\]$/.test(v)) found.add(v)
      else if (/^[[{]/.test(v)) {
        try { walk(JSON.parse(v)) } catch { /* plain text */ }
      }
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  for (const node of Object.values(graph)) walk(node.inputs)
  return [...found]
}

export function createInfer(graph, { info = {}, probes = {} } = {}) {
  const scalars = new Map()
  const medias = new Map()

  const value = (v) => (isLink(v) ? scalar(v[0], v[1]) : v)
  const num = (v) => {
    const n = Number(value(v))
    return Number.isFinite(n) ? n : undefined
  }

  function vars(node) {
    const out = {}
    for (const [k, v] of Object.entries(node.inputs)) if (k.startsWith('values.')) out[k.slice(7)] = value(v)
    return out
  }

  function scalar(id, slot = 0) {
    const key = `${id}:${slot}`
    if (scalars.has(key)) return scalars.get(key)
    scalars.set(key, undefined)
    const result = computeScalar(id, slot)
    scalars.set(key, result)
    return result
  }

  function computeScalar(id, slot) {
    const node = graph[id]
    if (!node) return undefined
    const { inputs } = node
    switch (node.class_type) {
      case 'PrimitiveInt':
      case 'PrimitiveFloat':
      case 'PrimitiveBoolean':
      case 'PrimitiveString':
      case 'PrimitiveStringMultiline':
        return value(inputs.value)
      case 'ComfyMathExpression': {
        const v = evaluate(value(inputs.expression), vars(node))
        return slot === 1 ? Math.trunc(v) : slot === 2 ? Boolean(v) : v
      }
      case 'ComfySwitchNode':
        return value(value(inputs.switch) ? inputs.on_true : inputs.on_false)
      case 'LTXFloatToInt':
        return Math.round(num(inputs.a))
      case 'StringConcatenate':
        return [value(inputs.string_a), value(inputs.string_b)].join(value(inputs.delimiter) ?? '')
      case 'GetImageSize': {
        const d = media(inputs.image)
        return [d?.w, d?.h, d?.n][slot]
      }
      case 'GetImageSizeAndCount': {
        const d = media(inputs.image)
        return [undefined, d?.w, d?.h, d?.n][slot]
      }
      case 'VHS_GetImageCount':
        return media(inputs.images)?.n
      case 'VHS_VideoInfoLoaded': {
        const d = media(inputs.video_info)
        return d && [d.fps, d.n, d.seconds, d.w, d.h][slot]
      }
      case 'VHS_LoadVideo':
        return slot === 1 ? media([id, 0])?.n : undefined
      case 'GetVideoComponents':
        return slot === 2 ? media(inputs.video)?.fps : undefined
      default:
        return undefined
    }
  }

  function media(link) {
    if (!isLink(link)) return undefined
    const [id, slot] = link
    const key = `${id}:${slot}`
    if (medias.has(key)) return medias.get(key)
    medias.set(key, undefined)
    const result = computeMedia(id, slot)
    medias.set(key, result)
    return result
  }

  const outputType = (node, slot) => info[node.class_type]?.output?.[slot]

  /** The file of the first picture the graph loads, to cut fake layers from. */
  function loadedPicture() {
    for (const node of Object.values(graph)) if (node.class_type === 'LoadImage') return probes[value(node.inputs.image)]?.path
    return undefined
  }

  function probeOf(file) {
    const p = probes[value(file)]
    return p ? { ...p } : undefined
  }

  function speechSeconds(inputs) {
    const text = String(value(inputs.text) ?? '')
    const speed = num(inputs.speed) ?? 1
    return Math.max(1, Math.round((text.length * 0.18 + 0.6) / speed * 100) / 100)
  }

  function base(node) {
    const names = [...MEDIA_INPUTS, ...Object.keys(node.inputs)]
    for (const name of names) {
      const v = node.inputs[name]
      if (!isLink(v)) continue
      if (name === 'on_true' || name === 'on_false') {
        const chosen = value(node.inputs.switch) ? node.inputs.on_true : node.inputs.on_false
        if (v !== chosen) continue
      }
      const d = media(v)
      if (d) return { ...d }
    }
    return undefined
  }

  function computeMedia(id, slot) {
    const node = graph[id]
    if (!node) return undefined
    const { class_type: cls, inputs } = node
    const type = outputType(node, slot)
    let d
    switch (cls) {
      case 'LoadImage':
      case 'LoadImageMask':
        d = probeOf(inputs.image) ?? { w: 512, h: 512 }
        d = { w: d.w, h: d.h, n: 1, alpha: d.alpha }
        break
      case 'LoadVideo':
        d = probeOf(inputs.file) ?? { w: 640, h: 360, n: 120, fps: 24, seconds: 5, sound: true }
        break
      case 'VHS_LoadVideo': {
        d = probeOf(inputs.video) ?? { w: 640, h: 360, n: 120, fps: 24, seconds: 5, sound: true }
        const rate = num(inputs.force_rate)
        if (rate) { d.n = Math.round(d.seconds * rate); d.fps = rate }
        const skip = num(inputs.skip_first_frames) ?? 0
        const every = num(inputs.select_every_nth) || 1
        d.n = Math.ceil(Math.max(0, d.n - skip) / every)
        const cap = num(inputs.frame_load_cap)
        if (cap) d.n = Math.min(d.n, cap)
        const cw = num(inputs.custom_width)
        const ch = num(inputs.custom_height)
        if (cw && ch) { d.w = cw; d.h = ch }
        else if (cw) { d.h = Math.round(d.h * cw / d.w); d.w = cw }
        else if (ch) { d.w = Math.round(d.w * ch / d.h); d.h = ch }
        d.seconds = d.n / (d.fps || 24)
        break
      }
      case 'LoadAudio':
        d = probeOf(inputs.audio) ?? { seconds: 5 }
        d = { seconds: d.seconds }
        break
      case 'EmptyAudio':
        d = { seconds: num(inputs.duration) }
        break
      default:
        d = base(node) ?? {}
    }
    apply(node, d)
    if (SPEECH.has(cls)) d.seconds = speechSeconds(inputs)
    if (MASKS.has(cls) || cls === 'MaskToImage') d.style = d.style === 'depth' ? 'depth' : 'mask'
    if (DEPTH.has(cls)) d.style = 'depth'
    if (POSE.has(cls)) d.style = 'pose'
    if (cls === 'SAM3_Detect' && value(inputs.individual_masks)) d.n = 2
    if (cls === 'JoinImageWithAlpha') d.alpha = true
    if (cls === 'CreateVideo') d.sound = isLink(inputs.audio)
    if (cls === 'ComfyReelSeparate' || cls === 'SAMAudioTextSeparator') d.stem = slot
    return narrow(d, type)
  }

  function apply(node, d) {
    const { class_type: cls, inputs } = node
    const w = num(inputs.width) ?? num(inputs.target_width)
    const h = num(inputs.height) ?? num(inputs.target_height)
    if (w && h) { d.w = w; d.h = h }
    const length = num(inputs.length)
    if (length && cls !== 'ImageFromBatch') d.n = length
    if (cls === 'ImageFromBatch') d.n = Math.min(num(inputs.length) ?? 1, Math.max(1, (d.n ?? 1) - (num(inputs.batch_index) ?? 0)))
    const batch = num(inputs.batch_size)
    if (batch && !length && /Latent|EmptyImage/.test(cls) && !/Audio/.test(cls)) d.n = batch
    if (batch && /Audio/.test(cls)) d.count = batch
    const seconds = num(inputs.seconds)
    if (seconds) d.seconds = seconds
    if (cls === 'TrimAudioDuration') d.seconds = Math.max(0, Math.min(num(inputs.duration) ?? d.seconds, (d.seconds ?? Infinity) - (num(inputs.start_index) ?? 0)))
    const fps = num(inputs.fps) ?? num(inputs.frame_rate)
    if (fps && cls !== 'BuildPoseFile') d.fps = fps
    if (cls === 'LTXVEmptyLatentAudio') d.seconds = (num(inputs.frames_number) ?? 0) / (num(inputs.frame_rate) || 24)
    const amount = num(inputs.amount)
    if (amount && /Repeat/.test(cls)) d.n = (d.n ?? 1) * amount
    const by = num(inputs.scale_by)
    if (by && d.w) { d.w = Math.round(d.w * by); d.h = Math.round(d.h * by) }
    const largest = num(inputs.largest_size)
    if (largest && d.w) {
      const s = largest / Math.max(d.w, d.h)
      d.w = Math.round(d.w * s)
      d.h = Math.round(d.h * s)
    }
    if (cls === 'ImageUpscaleWithModel' && d.w) {
      const factor = upscaleFactor(inputs.upscale_model)
      d.w *= factor
      d.h *= factor
    }
    if (cls === 'ImagePadForOutpaint' && d.w) {
      d.w += (num(inputs.left) ?? 0) + (num(inputs.right) ?? 0)
      d.h += (num(inputs.top) ?? 0) + (num(inputs.bottom) ?? 0)
    }
    if (cls === 'TrimVideoLatent' && d.n) d.n -= num(inputs.trim_amount) ?? 0
    if (cls === 'ComfyReelSpeed' && d.seconds) d.seconds /= num(inputs.rate) || 1
    if (cls === 'VideoCrop' && inputs.crop?.crop) {
      d.w = Number(inputs.crop.crop.width)
      d.h = Number(inputs.crop.crop.height)
    }
    // layers cut from the picture being split, so the app's check that a layer comes from the picture passes
    if (cls === 'EmptyQwenImageLayeredLatentImage') Object.assign(d, { n: (num(inputs.layers) ?? 1) + 1, alpha: true, source: loadedPicture() })
    if (cls === 'LatentCut' && value(inputs.dim) === 't') d.n = Math.max(1, Math.min(num(inputs.amount) ?? 1, (d.n ?? 1) - (num(inputs.index) ?? 0)))
    if (cls === 'ImageBatch') d.n = (media(inputs.image1)?.n ?? 1) + (media(inputs.image2)?.n ?? 1)
    if (cls === 'AudioMerge') d.seconds = Math.max(media(inputs.audio1)?.seconds ?? 0, media(inputs.audio2)?.seconds ?? 0)
    if (cls === 'ImageStitch' && d.w && isLink(inputs.image2)) {
      const other = media(inputs.image2)
      const dir = value(inputs.direction)
      if (other && (dir === 'right' || dir === 'left')) d.w += other.w
      if (other && (dir === 'up' || dir === 'down')) d.h += other.h
    }
  }

  function upscaleFactor(link) {
    const loader = isLink(link) ? graph[link[0]] : undefined
    const m = /(\d+)x/i.exec(String(loader?.inputs?.model_name ?? ''))
    return m ? Number(m[1]) : 4
  }

  function narrow(d, type) {
    if (type === 'AUDIO') return { seconds: d.seconds ?? (d.n && d.fps ? d.n / d.fps : d.n ? d.n / 24 : 5), stem: d.stem, count: d.count }
    if (type === 'IMAGE' || type === 'MASK') return { ...d, n: d.n ?? 1 }
    return d
  }

  function promptText() {
    for (const node of Object.values(graph)) {
      if (!/@prompt\b/.test(node._meta?.title ?? '')) continue
      for (const key of ['prompt', 'text', 'tags', 'value']) {
        const v = value(node.inputs[key])
        if (typeof v === 'string' && v.trim()) return v
      }
    }
    for (const node of Object.values(graph)) {
      for (const key of ['prompt', 'text', 'tags', 'description']) {
        const v = node.inputs[key]
        if (typeof v === 'string' && v.trim() && !v.endsWith(']')) return v
      }
    }
    return ''
  }

  return { value, scalar, media, promptText }
}
