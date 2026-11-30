import { randomUUID } from 'node:crypto'

/**
 * 组装一条可以安全 append 的 user/message 载荷。
 *
 * DSH 的会话校验要求每条消息自带非空 `id`（user/message 的 data 本身就是消息记录）。
 * 少写这一项时，写入当场不报错，但整段会话日志会在下次加载时被判为 corrupt，
 * 表现为「历史加载失败」或会话从列表里消失——排查成本极高，所以必须在这里统一生成。
 */
export function userMessagePayload(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: typeof text === 'string' ? text : '' }],
    source: { kind: 'user' },
  }
}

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
