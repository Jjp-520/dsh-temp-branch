// 把一个活着的会话从 DSH 内存里真正释放掉。
// 官方没有公开的「关闭会话」接口；agent-loop 会给每个会话挂两个带名字的 cordis effect，
// 调用其清理函数即完成 teardown（取消回合、关句柄、从 agents/sessions 摘除）。
// 找不到就返回 not-found，绝不假装释放成功。

const EFFECT = Symbol.for('cordis.effect')

export function findEffect(registry, label) {
  if (typeof registry?.values !== 'function') return undefined
  for (const runtime of registry.values()) {
    for (const fiber of runtime?.fibers ?? []) {
      for (const disposer of fiber?._disposables ?? []) {
        if (typeof disposer === 'function' && disposer[EFFECT]?.label === label) return disposer
      }
    }
  }
  return undefined
}

export async function releaseSession(registry, id) {
  for (const [kind, label] of [
    ['lifecycle', `agentLoop.lifecycle(${id})`],
    ['scope', `agentLoop.scope(${id})`],
  ]) {
    const disposer = findEffect(registry, label)
    if (disposer) {
      await disposer()
      return kind
    }
  }
  return 'not-found'
}
