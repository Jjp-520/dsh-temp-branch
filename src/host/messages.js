/**
 * 把 DSH 的 Message[]（content 为块数组或纯字符串）压成 { role, text }[]，
 * 供 buildSnapshot 使用。非文本块（工具调用等）直接丢弃。
 */
export function toTextMessages(messages) {
  const out = []
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || typeof message !== 'object') continue
    const role = message.role
    if (role !== 'user' && role !== 'assistant') continue
    const content = message.content
    let text = ''
    if (typeof content === 'string') text = content
    else if (Array.isArray(content)) {
      text = content
        .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('')
    }
    out.push({ role, text })
  }
  return out
}
