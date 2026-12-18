import { isOfflineApp, exportOfflineNote } from './nativeOffline'
export function noteExportName(title: string, extension: string) {
  const ext = ['.html', '.htm', '.md', '.markdown', '.txt', '.annotations.json'].includes(extension.toLowerCase()) ? extension.toLowerCase() : '.txt'
  const stem = Array.from(title).map(c => c.charCodeAt(0) < 32 ? '-' : c).join('').replace(/[\\/:*?"<>|]/g, '-').replace(/\.(html?|md|markdown|txt)$/i, '').trim().slice(0, 120) || '笔记'
  return stem + ext
}
export async function exportNoteText(title: string, content: string, extension: string) {
  const name = noteExportName(title, extension)
  if (isOfflineApp) { await exportOfflineNote(name, content); return }
  const mime = name.endsWith('.annotations.json') ? 'application/json' : /\.html?$/i.test(name) ? 'text/html' : /\.(md|markdown)$/i.test(name) ? 'text/markdown' : 'text/plain'
  const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
