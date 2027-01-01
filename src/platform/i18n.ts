export type Lang = 'zh' | 'en'

const KEY = 'comfyreel.lang'

let messages: Record<string, string> = {}

export let lang: Lang = 'en'

function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'zh' || v === 'en' ? v : null
  } catch { return null }
}

async function detectLang(): Promise<Lang> {
  const res = await fetch('/api/settings/Comfy.Locale').catch(() => null)
  const value = res?.ok ? await res.json().catch(() => null) : null
  return String(value || navigator.language).toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function setMessages(next: Lang, texts: Record<string, string>) {
  lang = next
  messages = texts
}

export async function initLocale() {
  const next = storedLang() ?? await detectLang()
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  setMessages(next, (await (next === 'zh' ? import('../locales/zh') : import('../locales/en'))).default)
}

export function setLang(next: Lang) {
  try { localStorage.setItem(KEY, next) } catch { }
  location.reload()
}

export function t(key: string, ...args: (string | number)[]): string {
  const text = messages[key] ?? key
  return args.length ? text.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? String(args[i]) : m)) : text
}
