import { createInfer, isLink } from './infer.mjs'

const even = (n) => Math.max(2, Math.round(n / 2) * 2)
const MAX_STILLS = 8
const UNIQUE = /_[0-9a-f]{12}$/
const LOADERS = ['unet_name', 'ckpt_name', 'model_name', 'clip_name', 'model_file', 'text_encoder', 'name', 'bg_removal_name']

function modelLabel(graph) {
  for (const key of LOADERS) {
    for (const node of Object.values(graph)) {
      const v = node.inputs[key]
      if (typeof v === 'string' && /\.(safetensors|pth?|ckpt|bin|gguf)$/.test(v)) return v.replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '')
    }
  }
  return ''
}

function prefixOf(node, fallback) {
  const raw = String(node.inputs.filename_prefix ?? fallback).replace(/\\/g, '/')
  const parts = raw.split('/')
  const name = parts.pop() || 'fake'
  return { subfolder: parts.join('/'), name }
}

function boxesText(d) {
  const w = d?.w ?? 1024
  const h = d?.h ?? 1024
  const box = (x0, x1) => ({ x: Math.round(w * x0), y: Math.round(h * 0.15), width: Math.round(w * (x1 - x0)), height: Math.round(h * 0.8) })
  return JSON.stringify([[box(0.12, 0.42), box(0.56, 0.86)]])
}

function textOf(graph, infer, source) {
  if (!isLink(source)) return String(source ?? '')
  const up = graph[source[0]]
  if (!up) return ''
  if (up.class_type === 'RTDETR_detect') return boxesText(infer.media(up.inputs.image))
  if (up.class_type === 'TextGenerate') return '这是一段用于测试的语音转写文本。'
  const v = infer.scalar(source[0], source[1])
  return v === undefined ? `fake ${up.class_type} output` : String(v)
}

function timelineVideo(node) {
  try {
    const spec = JSON.parse(node.inputs.timeline)
    const seconds = Number(spec.duration ?? spec.total ?? 0) || 5
    return { w: even(spec.width ?? 1280), h: even(spec.height ?? 720), fps: spec.fps ?? 30, seconds, sound: true }
  } catch {
    return { w: 1280, h: 720, fps: 30, seconds: 5, sound: true }
  }
}

export function planOutputs(graph, { info = {}, probes = {} } = {}) {
  const infer = createInfer(graph, { info, probes })
  const prompt = infer.promptText()
  const model = modelLabel(graph)
  const plans = []
  for (const [id, node] of Object.entries(graph)) {
    const def = info[node.class_type]
    if (!def?.output_node) continue
    const label = { model, prompt, kind: String(node.inputs.filename_prefix ?? node.class_type).replace(UNIQUE, '') }
    const { inputs } = node
    switch (node.class_type) {
      case 'SaveImage':
      case 'PreviewImage': {
        const d = infer.media(inputs.images) ?? { w: 512, h: 512, n: 1 }
        const count = Math.min(MAX_STILLS, Math.max(1, d.n ?? 1))
        const temp = node.class_type === 'PreviewImage'
        plans.push({ id, key: 'images', files: Array.from({ length: count }, (_, i) => ({ kind: 'image', w: d.w ?? 512, h: d.h ?? 512, alpha: d.alpha, source: d.source, style: d.style, index: i, label, type: temp ? 'temp' : 'output', ...prefixOf(node, temp ? 'ComfyUI_temp' : 'ComfyUI') })) })
        break
      }
      case 'SaveVideo': {
        const d = infer.media(inputs.video) ?? {}
        plans.push({ id, key: 'images', animated: true, files: [videoFile(d, node, label)] })
        break
      }
      case 'VHS_VideoCombine': {
        const d = { ...(infer.media(inputs.images) ?? {}) }
        d.fps = infer.value(inputs.frame_rate) ?? d.fps
        d.sound = isLink(inputs.audio)
        const save = infer.value(inputs.save_output) !== false
        plans.push({ id, key: 'gifs', files: [{ ...videoFile(d, node, label), type: save ? 'output' : 'temp', format: 'video/h264-mp4' }] })
        break
      }
      case 'SaveAudio':
      case 'SaveAudioMP3':
      case 'SaveAudioOpus': {
        const d = infer.media(inputs.audio) ?? { seconds: 5 }
        const count = Math.min(MAX_STILLS, Math.max(1, d.count ?? 1))
        plans.push({ id, key: 'audio', files: Array.from({ length: count }, (_, i) => ({ kind: 'audio', seconds: d.seconds ?? 5, stem: d.stem, index: i, label, type: 'output', ...prefixOf(node, 'audio/ComfyUI') })) })
        break
      }
      case 'SaveGLB': {
        const up = isLink(inputs.mesh) ? graph[inputs.mesh[0]] : undefined
        plans.push({ id, key: '3d', files: [{ kind: 'glb', skinned: up?.class_type === 'BuildPoseFile', animated: up?.class_type === 'BuildPoseFile' && isLink(up.inputs.pose_data), label, type: 'output', ...prefixOf(node, '3d/ComfyUI') }] })
        break
      }
      case 'PreviewAny':
        plans.push({ id, key: 'text', text: textOf(graph, infer, inputs.source) })
        break
      case 'ComfyReelTimeline':
        plans.push({ id, key: 'images', animated: true, files: [videoFile(timelineVideo(node), node, label)] })
        break
      default:
        plans.push({ id, key: null })
    }
  }
  return { plans, prompt, model }
}

function videoFile(d, node, label) {
  const fps = d.fps || 24
  const frames = d.n ?? Math.round((d.seconds ?? 5) * fps)
  return {
    kind: 'video',
    w: even(d.w ?? 640),
    h: even(d.h ?? 360),
    fps,
    frames,
    seconds: Math.max(0.2, frames / fps),
    sound: d.sound !== false,
    style: d.style,
    label,
    type: 'output',
    ...prefixOf(node, 'video/ComfyUI'),
  }
}
