import { create } from 'zustand'

import { api } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { CLIENT_ID, onComfyEvent } from '../platform/comfy/ws'

export interface AskOption { id: string; label: string; description?: string }
interface AskQuestion { id: string; prompt: string; options: AskOption[]; max_selections: number; allow_other: boolean; required: boolean }
export interface AskAnswer { selected: string[]; other_text: string }
export interface BotBlock {
  type: string
  text?: string
  name?: string
  input?: Record<string, any>
  id?: string
  status?: string
  duration_ms?: number
  url?: string
  node?: string
  level?: string
  ask_id?: string
  prompt?: string
  options?: AskOption[]
  min_selections?: number
  max_selections?: number
  allow_other?: boolean
  kind?: string
  action?: string
  detail?: string
  selected?: string[]
  other_text?: string
  questions?: AskQuestion[]
  answers?: Record<string, AskAnswer>
  value?: number
  mode?: string
  chat_id?: string
  title?: string
}
export interface BotMessage { id: string; chat_id: string; role: 'user' | 'assistant'; blocks: BotBlock[]; status: string; created_at: number; usage?: { context_tokens?: number } | null }
export interface BotChat {
  id: string
  user: string
  project: string
  title: string
  provider: string
  run_mode: 'auto' | 'ask'
  busy?: boolean
  failed?: boolean
  created_at: number
  updated_at: number
}
interface ModelOption { value: string; label: string; group: string }
export interface ProviderInfo {
  id: string
  label: string
  available: boolean
  version: string
  detail: string
  branch: boolean
  attachments: boolean
  models: string[]
  model_options?: ModelOption[]
  context_window?: number
}
export type BotSettings = Record<string, string | boolean>

interface BotState {
  open: boolean
  settingsOpen: boolean
  enabled: boolean | null
  providers: ProviderInfo[]
  settings: BotSettings
  chats: BotChat[]
  chatId: string | null
  messages: BotMessage[]
  newProvider: string
  newRunMode: 'auto' | 'ask'
  draft: string
}

export const useBot = create<BotState>(() => ({
  open: false,
  settingsOpen: false,
  enabled: null,
  providers: [],
  settings: {},
  chats: [],
  chatId: null,
  messages: [],
  newProvider: '',
  newRunMode: 'ask',
  draft: '',
}))

const get = useBot.getState
const set = useBot.setState

export const toolName = (name = '') => name.replace(/^mcp__\w+__/, '')
export const toolLabel = (name?: string) => {
  const key = `bot.tool.${toolName(name)}`
  const label = t(key)
  return label === key ? toolName(name) : label
}

let project = ''
let me = ''

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await api(path, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `${path} failed: ${res.status}`)
  return body as T
}

const send = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export async function loadProviders() {
  const status = await json<{ enabled: boolean; user: string; providers: ProviderInfo[] }>('/comfyreel/bot/status')
  me = status.user
  set({ enabled: status.enabled, providers: status.providers })
}

export async function saveSettings(patch: BotSettings) {
  set({ settings: await json<BotSettings>('/comfyreel/settings', send(patch, 'PUT')) })
}

export function defaultProvider(): string {
  const { providers, settings } = get()
  const saved = String(settings['bot-provider'] ?? '')
  return providers.find((p) => p.id === saved && p.available)?.id ?? providers.find((p) => p.available)?.id ?? providers[0]?.id ?? ''
}

export const currentChat = () => get().chats.find((c) => c.id === get().chatId) ?? null

async function loadChats() {
  set({ chats: (await json<{ chats: BotChat[] }>(`/comfyreel/bot/chats?project=${encodeURIComponent(project)}`)).chats })
}

export async function openChat(id: string | null) {
  set({ chatId: id })
  if (!id) return set({ messages: [] })
  const { chat, messages } = await json<{ chat: BotChat; messages: BotMessage[] }>(`/comfyreel/bot/chats/${id}`)
  if (get().chatId !== id) return
  upsertChat(chat)
  set({ messages })
}

function upsertChat(chat: BotChat) {
  if (chat.project !== project || chat.user !== me) return
  const list = get().chats
  set({ chats: list.some((c) => c.id === chat.id) ? list.map((c) => (c.id === chat.id ? { ...c, ...chat } : c)) : [chat, ...list] })
}

async function ensureChat(): Promise<BotChat> {
  const current = currentChat()
  if (current) return current
  const provider = get().newProvider || defaultProvider()
  if (!provider) throw new Error(t('bot.noAgent'))
  const { chat } = await json<{ chat: BotChat }>('/comfyreel/bot/chats', send({ project, provider, run_mode: get().newRunMode }))
  upsertChat(chat)
  set({ chatId: chat.id, messages: [] })
  return chat
}

export interface Ref { id: string; src: string; name: string; kind: 'image' | 'video' | 'audio' | 'pdf' }

export interface Source { chat_id: string; title: string }

export async function sendMessage(text: string, refs: Ref[], context = '', skill: string | null = null, setter = '', source: Source | null = null) {
  const chat = await ensureChat()
  return (await json<{ user_message: BotMessage }>(`/comfyreel/bot/chats/${chat.id}/send`, send({ text, refs, context, skill, setter, source, client_id: CLIENT_ID }))).user_message
}

export async function stopTurn() {
  const chat = currentChat()
  if (chat?.busy) await json(`/comfyreel/bot/chats/${chat.id}/stop`, { method: 'POST' })
}

export async function compactChat(id: string) {
  await json(`/comfyreel/bot/chats/${id}/compact`, { method: 'POST' })
}

export async function dropQueued(messageId: string) {
  const chat = currentChat()
  if (chat) await json(`/comfyreel/bot/chats/${chat.id}/queue/${messageId}`, { method: 'DELETE' })
}

export async function sendQueuedNow(messageId: string) {
  const chat = currentChat()
  if (chat) await json(`/comfyreel/bot/chats/${chat.id}/queue/${messageId}/send`, { method: 'POST' })
}

export async function answerAsk(askId: string, answer: AskAnswer | { answers: Record<string, AskAnswer> }) {
  const chat = currentChat()
  if (chat) await json(`/comfyreel/bot/chats/${chat.id}/asks/${askId}/answer`, send(answer))
}

export async function saveBlocks(m: BotMessage, blocks: BotBlock[]) {
  set({ messages: get().messages.map((x) => (x.id === m.id ? { ...x, blocks } : x)) })
  await json(`/comfyreel/bot/chats/${m.chat_id}/messages/${m.id}`, send({ blocks }, 'PATCH'))
}

export const voteMessage = (m: BotMessage, value: number) => saveBlocks(m, [...m.blocks.filter((b) => b.type !== 'vote'), ...(value ? [{ type: 'vote', value }] : [])])

export async function updateChat(id: string, patch: Partial<Pick<BotChat, 'title' | 'run_mode'>>) {
  upsertChat((await json<{ chat: BotChat }>(`/comfyreel/bot/chats/${id}`, send(patch, 'PATCH'))).chat)
}

export async function deleteChat(id: string) {
  await json(`/comfyreel/bot/chats/${id}`, { method: 'DELETE' })
  set({ chats: get().chats.filter((c) => c.id !== id) })
  if (get().chatId === id) await openChat(null)
}

function patchMessage(chatId: string, messageId: string, fn: (m: BotMessage) => BotMessage) {
  if (get().chatId !== chatId) return
  set({ messages: get().messages.map((m) => (m.id === messageId ? fn(m) : m)) })
}

const append = (m: BotMessage, block: BotBlock): BotMessage => ({ ...m, blocks: [...m.blocks, block] })

const reducers: Record<string, (e: any) => void> = {
  chat_created: (e) => upsertChat(e.chat),
  chat_updated: (e) => upsertChat(e.chat),
  chat_deleted: (e) => {
    set({ chats: get().chats.filter((c) => c.id !== e.chat_id) })
    if (get().chatId === e.chat_id) void openChat(null)
  },
  messages_logged: (e) => {
    if (get().chatId === e.chat_id) set({ messages: [...get().messages, ...e.messages] })
  },
  messages_deleted: (e) => {
    if (get().chatId === e.chat_id) set({ messages: get().messages.filter((m) => !e.message_ids.includes(m.id)) })
  },
  compact_start: (e) => {
    set({ chats: get().chats.map((c) => (c.id === e.chat_id ? { ...c, busy: true } : c)) })
    if (get().chatId === e.chat_id) set({ messages: [...get().messages, e.message] })
  },
  message_queued: (e) => {
    if (get().chatId === e.chat_id) set({ messages: [...get().messages, e.user_message] })
  },
  turn_start: (e) => {
    set({ chats: get().chats.map((c) => (c.id === e.chat_id ? { ...c, busy: true } : c)) })
    if (get().chatId !== e.chat_id) return
    set({ messages: [...get().messages.filter((m) => m.id !== e.user_message.id), e.user_message, e.assistant_message] })
  },
  turn_delta: (e) => patchMessage(e.chat_id, e.message_id, (m) => {
    const last = m.blocks.at(-1)
    return last?.type === 'text' ? { ...m, blocks: [...m.blocks.slice(0, -1), { ...last, text: (last.text ?? '') + e.text }] } : append(m, { type: 'text', text: e.text })
  }),
  turn_tool_use: (e) => patchMessage(e.chat_id, e.message_id, (m) => append(m, { type: 'tool_use', name: e.name, input: e.input, id: e.id })),
  turn_tool_result: (e) => patchMessage(e.chat_id, e.message_id, (m) => append(m, { type: 'tool_result', name: e.name, text: e.text, status: e.status, id: e.id, duration_ms: e.duration_ms })),
  turn_ask: (e) => patchMessage(e.chat_id, e.message_id, (m) => append(m, { type: 'ask', status: 'pending', ...e })),
  turn_ask_resolved: (e) => patchMessage(e.chat_id, e.message_id, (m) => ({
    ...m,
    blocks: m.blocks.map((b) => (b.type === 'ask' && b.ask_id === e.ask_id
      ? { ...b, status: e.status, selected: e.selected ?? b.selected, other_text: e.other_text ?? b.other_text, answers: e.answers ?? b.answers }
      : b)),
  })),
  turn_done: (e) => {
    set({ chats: get().chats.map((c) => (c.id === e.chat_id ? { ...c, busy: false, failed: e.status === 'error', ...(e.title ? { title: e.title } : {}) } : c)) })
    if (get().chatId === e.chat_id) void openChat(e.chat_id)
  },
}

export async function refreshBot() {
  const [, settings] = await Promise.all([loadProviders(), json<BotSettings>('/comfyreel/settings')])
  set({ settings })
  if (get().enabled) await loadChats()
  else set({ chats: [] })
}

export function startBot(projectId: string) {
  project = projectId
  void refreshBot()
  return onComfyEvent('comfyreel-bot', (e: { event: string }) => reducers[e.event]?.(e))
}
