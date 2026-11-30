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
