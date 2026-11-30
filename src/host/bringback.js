/** 取最后一条非空的助手回答（带回主对话用）。 */
export function pickLastAssistant(messages) {
  const rows = Array.isArray(messages) ? messages : []
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const message = rows[i]
    if (!message || message.role !== 'assistant') continue
    const text = typeof message.text === 'string' ? message.text.trim() : ''
    if (text) return text
  }
  return ''
}

/** 带回时在文本前加一个明确的来源标记，免得以后看不出它是外来的。 */
export function formatBringBack(text, label = '来自临时对话') {
  const body = typeof text === 'string' ? text.trim() : ''
  if (!body) return ''
  return `【${label}】\n${body}`
}

/**
 * 按模式组装一次带回：
 * - raw：原样带回最后一条回答（不调模型）
 * - summary：优先用模型总结；总结为空/失败时退回最后一条回答
 * 返回 { text, mode } 或 null（没有可带回的内容）。
 */
export function chooseBringBack(mode, messages, summary) {
  const wanted = mode === 'raw' ? 'raw' : 'summary'
  const digest = typeof summary === 'string' ? summary.trim() : ''

  if (wanted === 'summary' && digest) {
    return { text: formatBringBack(digest, '临时对话的结论'), mode: 'summary' }
  }

  const last = pickLastAssistant(messages)
  if (!last) return null
  return { text: formatBringBack(last), mode: wanted === 'raw' ? 'raw' : 'last' }
}
