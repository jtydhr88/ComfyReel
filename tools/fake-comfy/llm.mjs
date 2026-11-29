import { randomUUID } from 'node:crypto'

const MODEL = 'fake-llm'

const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : '')

function lastJson(text) {
  const parts = text.split('\n\n')
  for (let i = parts.length - 1; i >= 0; i--) {
    const chunk = parts.slice(i).join('\n\n').trim()
    if (!/^[[{]/.test(chunk)) continue
    try { return JSON.parse(chunk) } catch { /* keep looking */ }
  }
  return null
}

const fillIn = (template, item) => (typeof template === 'string' ? template.replace(/\$(\w+)/g, (m, k) => (item && k in item ? String(item[k]) : m)) : template)

function mapReply({ list, item, wrap }, text) {
  const input = lastJson(text)
  const rows = (list ? input?.[list] : input) ?? []
  const out = (Array.isArray(rows) ? rows : []).map((row) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, fillIn(v, row)])))
  return JSON.stringify(wrap ? { [wrap]: out } : out)
}

export function createLlm() {
  let rules = []
  const log = []

  function choose(messages) {
    const last = messages.at(-1) ?? {}
    const afterTool = last.role === 'tool'
    const userText = textOf([...messages].reverse().find((m) => m.role === 'user')?.content)
    const all = messages.map((m) => textOf(m.content)).join('\n')
    for (const rule of rules) {
      if (rule.used) continue
      if (rule.afterTool !== undefined && rule.afterTool !== afterTool) continue
      const target = rule.scope === 'all' ? all : afterTool && rule.scope !== 'user' ? textOf(last.content) : userText
      const found = rule.match ? new RegExp(rule.match, rule.flags ?? 's').exec(target) : []
      if (!found) continue
      if (rule.once) rule.used = true
      return { rule, groups: found }
    }
    return { rule: { reply: afterTool ? '好的，已完成。' : '这是假 LLM 的回复。' }, groups: [] }
  }

  function complete(body) {
    const messages = body.messages ?? []
    const { rule, groups } = choose(messages)
    const put = (text) => text.replace(/\$(\d)/g, (m, i) => groups[i] ?? m)
    const userText = textOf([...messages].reverse().find((m) => m.role === 'user')?.content)
    const message = { role: 'assistant', content: rule.mapJson ? mapReply(rule.mapJson, userText) : put(rule.reply ?? '') }
    if (rule.tools?.length) {
      message.tool_calls = rule.tools.map((t) => ({ id: `call_${randomUUID().slice(0, 8)}`, type: 'function', function: { name: t.name, arguments: put(JSON.stringify(t.arguments ?? {})) } }))
    }
    log.push({ time: Date.now(), messages, tools: (body.tools ?? []).map((t) => t.function?.name), rule: rule.name ?? rule.match ?? 'default', reply: message })
    return {
      id: `chatcmpl-${randomUUID().slice(0, 12)}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: body.model ?? MODEL,
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    }
  }

  return {
    models: () => ({ object: 'list', data: [{ id: MODEL, object: 'model', owned_by: 'fake-comfy' }] }),
    complete,
    setRules: (next, append = false) => { rules = append ? [...rules, ...next] : [...next] },
    rules: () => rules,
    log,
  }
}
