/**
 * 把主会话消息裁成一份"最近 N 轮"的快照。
 * 一轮以 user 消息开始；只保留 user / assistant 的非空文本，丢弃工具结果。
 */
export function buildSnapshot(messages, turns) {
  const clean = []
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message) continue
    if (message.role !== 'user' && message.role !== 'assistant') continue
    if (typeof message.text !== 'string' || message.text.length === 0) continue
    clean.push({ role: message.role, text: message.text })
  }

  const starts = []
  clean.forEach((message, index) => {
    if (message.role === 'user') starts.push(index)
  })
  if (starts.length === 0) return { seed: [], turns: 0 }

  const wanted = Math.max(1, Math.min(Number(turns) || 0, starts.length))
  const from = starts[starts.length - wanted]
  return { seed: clean.slice(from), turns: wanted }
}
