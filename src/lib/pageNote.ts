export function blankNoteContent(path: string): string {
  if (!path.toLowerCase().endsWith('.html')) return ''
  const title = path.split('/').pop()!.replace(/\.html$/i, '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!))
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px/1.85 system-ui,sans-serif;max-width:760px;margin:auto;padding:24px;overflow-wrap:anywhere;white-space:pre-wrap}img{max-width:100%;height:auto}</style></head><body data-circlenote-page="1"></body></html>`
}

export function isPageNote(content: string): boolean {
  return /<body\b[^>]*\bdata-circlenote-page=["']1["']/i.test(content)
}
