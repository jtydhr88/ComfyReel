export type Lang = 'zh' | 'en'

let messages: Record<string, string> = {}

export let lang: Lang = 'en'

export async function initLocale() {
  const res = await fetch('/api/settings/Comfy.Locale').catch(() => null)
  const value = res?.ok ? await res.json().catch(() => null) : null
  lang = String(value || navigator.language).toLowerCase().startsWith('zh') ? 'zh' : 'en'
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  messages = (await (lang === 'zh' ? import('../locales/zh') : import('../locales/en'))).default
}

export function t(key: string, ...args: (string | number)[]): string {
  const text = messages[key] ?? key
  return args.length ? text.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? String(args[i]) : m)) : text
}
