/**
 * 布局恢复时，临时对话的 tab 一律丢弃：它指向的会话关闭即销毁，
 * 恢复出来只会是空标签（"假装还在"）。
 */
export function pickStaleTabs(tabs) {
  if (!Array.isArray(tabs)) return []
  return tabs.filter((tab) => tab && tab.kind === 'temp-chat' && tab.id !== undefined).map((tab) => tab.id)
}
