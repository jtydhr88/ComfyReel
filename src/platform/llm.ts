import { api } from './comfy/api'
import { t } from './i18n'
import { fill } from './prompt'
import optimize from './prompts/optimize.md?raw'
import writer from './prompts/writer.md?raw'

export const WRITER_SYSTEM = fill(writer)

export const OPTIMIZE_SYSTEM = fill(optimize)

export async function ask(prompt: string, system: string, images: string[] = []): Promise<string> {
  const res = await api('/comfyreel/bot/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: prompt, system, images }) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? t('llm.agentCallFailed', res.status))
  return (body.text as string).replace(/<think>[\s\S]*?<\/think>/g, '').trim()
}

export const optimizePrompt = (prompt: string, images: string[]) => ask(prompt, OPTIMIZE_SYSTEM, images.slice(0, 1))
