/** File APIs use Unix seconds; tolerate millisecond timestamps from other sources. */
export function noteDate(mtime?: number): string {
  if (typeof mtime !== 'number' || !Number.isFinite(mtime) || mtime <= 0) return ''
  const date = new Date(mtime < 100_000_000_000 ? mtime * 1000 : mtime)
  if (!Number.isFinite(date.getTime())) return ''
  return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}
