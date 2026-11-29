import type { PromptGraph } from '../platform/comfy/api'
import type { Built } from '../generation/ops'
import { hexToRgb, isHex, labToRgb, rgbToHex, rgbToLab } from './color'
import type { Palette } from './direction'

export const DEFAULT_GRADE = 0.5

const SHARES = [0.36, 0.24, 0.18, 0.13, 0.09]

const CHROMA_SPREAD = 12

type Link = [string, number]

const share = (i: number) => SHARES[i] ?? SHARES.at(-1)!

export const gradeOf = (p: Palette | undefined) => (p && p.colors.some(isHex) ? p.grade ?? DEFAULT_GRADE : 0)

export function gradeColors(colors: string[]): string[] {
  const labs = colors.map((c) => rgbToLab(hexToRgb(c)))
  const total = labs.reduce((s, _, i) => s + share(i), 0)
  const mean = [1, 2].map((k) => labs.reduce((s, l, i) => s + l[k] * share(i), 0) / total)
  const spread = Math.sqrt(labs.reduce((s, l, i) => s + ((l[1] - mean[0]) ** 2 + (l[2] - mean[1]) ** 2) * share(i), 0) / total)
  const k = spread > CHROMA_SPREAD ? CHROMA_SPREAD / spread : 1
  return labs.map(([l, a, b]) => rgbToHex(labToRgb([l, mean[0] + (a - mean[0]) * k, mean[1] + (b - mean[1]) * k])))
}

function swatches(g: PromptGraph, colors: string[]): Link {
  let last: Link | null = null
  colors.forEach((c, i) => {
    g[`pal_s${i}`] = { class_type: 'EmptyImage', inputs: { width: Math.max(8, Math.round(512 * share(i))), height: 256, batch_size: 1, color: parseInt(c.slice(1), 16) } }
    if (last) {
      g[`pal_j${i}`] = {
        class_type: 'ImageStitch',
        inputs: { image1: last, image2: [`pal_s${i}`, 0], direction: 'right', match_image_size: false, spacing_width: 0, spacing_color: 'white' },
      }
      last = [`pal_j${i}`, 0]
    } else last = [`pal_s${i}`, 0]
  })
  return last!
}

function framesInput(g: PromptGraph, result: string): { node: PromptGraph[string]; key: string; video: boolean } | null {
  const save = g[result]
  if (Array.isArray(save?.inputs.images)) return { node: save, key: 'images', video: false }
  const source = Array.isArray(save?.inputs.video) ? g[(save.inputs.video as Link)[0]] : undefined
  return source?.class_type === 'CreateVideo' && Array.isArray(source.inputs.images) ? { node: source, key: 'images', video: true } : null
}

export function withPaletteGrade(built: Built, palette: Palette | undefined): Built {
  const strength = gradeOf(palette)
  if (!strength || built.chain) return built
  const target = framesInput(built.graph, built.result)
  if (!target) return built
  const g = built.graph
  g.pal_rgb = { class_type: 'SplitImageWithAlpha', inputs: { image: target.node.inputs[target.key] } }
  g.pal_grade = {
    class_type: 'ColorTransfer',
    inputs: {
      image_target: ['pal_rgb', 0], image_ref: swatches(g, gradeColors(palette!.colors.filter(isHex))),
      method: 'reinhard_lab', source_stats: target.video ? 'uniform' : 'per_frame', strength,
    },
  }
  if (target.video) target.node.inputs[target.key] = ['pal_grade', 0]
  else {
    g.pal_alpha = { class_type: 'JoinImageWithAlpha', inputs: { image: ['pal_grade', 0], alpha: ['pal_rgb', 1] } }
    target.node.inputs[target.key] = ['pal_alpha', 0]
  }
  return built
}
