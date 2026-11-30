/** 只保留最近的尾部若干字符；太长的记录对模型没帮助，还会挤掉指令。 */
export function clampTranscript(lines, maxChars = 6000) {
  const text = Array.isArray(lines) ? lines.join('\n') : String(lines ?? '')
  if (text.length <= maxChars) return text
  return `…（前文省略）…\n${text.slice(text.length - maxChars)}`
}

/** 让临时对话的模型把讨论收敛成一段可带回的结论。 */
export function buildSummaryPrompt(messages, maxChars = 6000) {
  const rows = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .filter((m) => typeof m.text === 'string' && m.text.trim())
  const lines = rows.map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.text.trim()}`)
  const transcript = clampTranscript(lines, maxChars)

  const system = [
    '你是严谨的中文助理。任务：把一段讨论总结成可以直接带回主对话的结论。',
    '要求：',
    '- 只输出结论本身，不要复述过程，不要寒暄，不要代码围栏。',
    '- 3 到 6 句，尽量具体；有争议就写清分歧和各自的理由。',
    '- 不确定的地方明确写“未定”，不要编造。',
  ].join('\n')

  const user = transcript
    ? `请总结下面这段讨论，给出结论（3–6 句）：\n\n${transcript}`
    : '这段讨论还没有内容。请直接回复：暂无结论。'

  return { system, user }
}
