/**
 * 把快照转成一段可读的上下文文本。
 * 助手消息的 append 形状要求内嵌 provider stream，风险高；这里改用一条
 * user/message 承载整段上下文，模型仍能看到此前的问答。
 */
export function formatContextBlock(seed) {
  const rows = Array.isArray(seed) ? seed.filter((m) => m && typeof m.text === 'string' && m.text) : []
  if (rows.length === 0) return ''
  const lines = rows.map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.text}`)
  return `以下是此前对话的记录，供你了解上下文：\n\n${lines.join('\n')}`
}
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
