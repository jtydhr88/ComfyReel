import { ask } from '../platform/llm'
import { fill } from '../platform/prompt'
import spec from './prompts/spec.md?raw'
import { normalize, type Spec } from './spec'

export const POSES = ['stand', 'walk', 'run', 'sit', 'wave', 'point', 'talk', 'phone', 'arms_crossed', 'dance', 'fight', 'bow', 'nod', 'crouch', 'sleep', 'cheer', 'tired', 'angry', 'listen'] as const

const RULES = fill(spec, { poses: POSES.join('|') })

export interface SpecRequest { prompt: string; previous: Spec | null; aspect: string; duration: number | 'auto'; images?: string[] }

export async function writeSpec({ prompt, previous, aspect, duration, images = [] }: SpecRequest): Promise<Spec> {
  const length = duration === 'auto' ? '时长按内容决定（一般 8 到 20 秒）。' : `时长固定为 ${duration} 秒。`
  const refs = images.length ? `\n\n附带的 ${images.length} 张图片是参考图：按图中的场景布局、人物站位、机位角度和氛围来搭建或调整。` : ''
  const text = previous
    ? `当前的场景说明：\n${JSON.stringify(previous)}\n\n按下面的要求修改，输出修改后的完整 JSON（没要求改的部分保持原样）：\n${prompt}${refs}`
    : `${prompt}\n\n画幅 ${aspect}。${length}${refs}`
  const reply = await ask(text, RULES, images)
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply)
  const json = fenced ? fenced[1] : reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)
  return normalize(JSON.parse(json), previous ? 'auto' : duration)
}
