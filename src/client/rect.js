export const DEFAULT_RECT = { x: 120, y: 110, w: 560, h: 660 }
const MIN_W = 200
const MIN_H = 150

/** 浮窗矩形按父会话 id 记住：临时 id 关闭即销毁，记它永远不会命中。 */
export function rectKey(parentSessionId) {
  return `tempChat.rect.${parentSessionId}`
}

const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
// 宽高必须为正：0 或负数在浮窗上没有意义，按默认尺寸处理
const size = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback)

/**
 * 把矩形钳制到可见区域内：先保证最小尺寸，再保证右下角不越界。
 * 视口比最小尺寸还小时，优先保证可见（允许小于最小尺寸）。
 */
export function clampRect(rect, viewport) {
  const vw = num(viewport?.w, 1280)
  const vh = num(viewport?.h, 800)
  const source = rect && typeof rect === 'object' ? rect : DEFAULT_RECT

  const w = Math.min(Math.max(size(source.w, DEFAULT_RECT.w), Math.min(MIN_W, vw)), vw)
  const h = Math.min(Math.max(size(source.h, DEFAULT_RECT.h), Math.min(MIN_H, vh)), vh)
  const x = Math.min(Math.max(num(source.x, DEFAULT_RECT.x), 0), Math.max(vw - w, 0))
  const y = Math.min(Math.max(num(source.y, DEFAULT_RECT.y), 0), Math.max(vh - h, 0))
  return { x, y, w, h }
}

/** 读回上次位置；没有或坏掉就返回 undefined。 */
export function loadRect(storage, parentSessionId) {
  try {
    const raw = storage?.getItem?.(rectKey(parentSessionId))
    if (!raw) return undefined
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

export function saveRect(storage, parentSessionId, rect) {
  try {
    storage?.setItem?.(rectKey(parentSessionId), JSON.stringify(rect))
  } catch {
    // 存不下不影响本次使用
  }
}
