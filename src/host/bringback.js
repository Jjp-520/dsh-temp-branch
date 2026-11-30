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
 * 决定这段临时对话该带回什么。
 *
 * - `raw`：原样带回最后一条回答，不调模型（确定性、瞬时，测试与短问答用这条）；
 * - `summary`：优先用模型结论，模型没给（路由不可用/空输出）就退回最后一条回答。
 *
 * 返回 undefined 表示还没东西可带。
 */
export function chooseBringBack(mode, messages, summary) {
  const conclusion = typeof summary === 'string' ? summary.trim() : ''
  const useSummary = mode !== 'raw' && conclusion !== ''
  const body = useSummary ? conclusion : pickLastAssistant(messages)
  if (!body) return undefined
  return {
    text: formatBringBack(body, useSummary ? '临时对话的结论' : '来自临时对话'),
    mode: useSummary ? 'summary' : 'last',
  }
}
