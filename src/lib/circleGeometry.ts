import type { Point } from '../types'

/** 射线法判断点是否在多边形内 */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * 命中检测：找出被圈住的最佳 block。
 * 得分 = 交集面积比 + 中心点入圈加成。
 * points 与 container 使用同一坐标系（滚动内容坐标）。
 */
export function findHitBlock(points: Point[], container: HTMLElement): string | null {
  if (points.length < 8) return null
  const cRect = container.getBoundingClientRect()
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const pathW = maxX - minX
  const pathH = maxY - minY
  if (pathW < 24 || pathH < 24) return null
  const pathArea = pathW * pathH

  let bestId: string | null = null
  let bestScore = 0
  container.querySelectorAll<HTMLElement>('[data-block-id]').forEach((el) => {
    const r = el.getBoundingClientRect()
    const bx = r.left - cRect.left
    const by = r.top - cRect.top
    const ix = Math.max(0, Math.min(maxX, bx + r.width) - Math.max(minX, bx))
    const iy = Math.max(0, Math.min(maxY, by + r.height) - Math.max(minY, by))
    const inter = ix * iy
    if (inter <= 0) return
    const blockArea = r.width * r.height
    let score = inter / Math.min(blockArea, pathArea)
    const center: Point = { x: bx + r.width / 2, y: by + r.height / 2 }
    if (pointInPolygon(center, points)) score += 0.6
    if (score > bestScore) {
      bestScore = score
      bestId = el.dataset.blockId ?? null
    }
  })
  return bestScore > 0.28 ? bestId : null
}
