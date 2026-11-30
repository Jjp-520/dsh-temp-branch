export const DEFAULT_RECT = { x: 120, y: 110, w: 560, h: 660 }
const MIN_W = 200
const MIN_H = 150

/** 娴獥鐭╁舰鎸夌埗浼氳瘽 id 璁颁綇锛氫复鏃?id 鍏抽棴鍗抽攢姣侊紝璁板畠姘歌繙涓嶄細鍛戒腑銆?*/
export function rectKey(parentSessionId) {
  return `tempChat.rect.${parentSessionId}`
}

const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
// 瀹介珮蹇呴』涓烘锛? 鎴栬礋鏁板湪娴獥涓婃病鏈夋剰涔夛紝鎸夐粯璁ゅ昂瀵稿鐞?const size = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback)

/**
 * 鎶婄煩褰㈤挸鍒跺埌鍙鍖哄煙鍐咃細鍏堜繚璇佹渶灏忓昂瀵革紝鍐嶄繚璇佸彸涓嬭涓嶈秺鐣屻€? * 瑙嗗彛姣旀渶灏忓昂瀵歌繕灏忔椂锛屼紭鍏堜繚璇佸彲瑙侊紙鍏佽灏忎簬鏈€灏忓昂瀵革級銆? */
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

/** 璇诲洖涓婃浣嶇疆锛涙病鏈夋垨鍧忔帀灏辫繑鍥?undefined銆?*/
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
    // 瀛樹笉涓嬩笉褰卞搷鏈浣跨敤
  }
}
