import { isOfflineApp, localAssetUrl } from './nativeOffline.ts'
export interface NoteSource { connectorId: string; projectId: string; path: string; base: string; readOnly?:boolean;assetToken?:string }
const hasControls = (value: string) => Array.from(value).some((char) => char.charCodeAt(0) < 32)
const NOTE_EXTENSIONS = /\.(md|markdown|html|txt)$/i
const RESOURCE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|css|woff2?)$/i

/** Resolve within the registered notebook, including sibling files and encoded names. */
export function relativeNotePath(value: string, currentPath: string): { path: string; hash: string } | undefined {
  if (!value || (hasControls(value) || value.includes('\\')) || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return
  const [withoutHash, ...hashParts] = value.split('#')
  const raw = withoutHash.split('?')[0]
  let decoded: string
  try { decoded = decodeURIComponent(raw) } catch { return }
  if ((hasControls(decoded) || decoded.includes('\\'))) return
  const parts = decoded.startsWith('/') ? [] : currentPath.split('/').slice(0, -1)
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (!parts.length) return; parts.pop(); continue }
    if (part.startsWith('.')) return
    parts.push(part)
  }
  return { path: raw ? parts.join('/') : currentPath, hash: hashParts.length ? `#${hashParts.join('#')}` : '' }
}

export function noteHref(value: string, source?: NoteSource): string | undefined {
  if (!value || hasControls(value)) return
  if (value.startsWith('#')) return value
  if (/^(https?:|mailto:|tel:)/i.test(value)) {
    try { const url = new URL(value); if (!url.username && !url.password) return url.href } catch { return }
    return
  }
  if (!source) return
  const target = relativeNotePath(value, source.path)
  if (target && NOTE_EXTENSIONS.test(target.path)) return `/note/${encodeURIComponent(`${source.connectorId}:${target.path}`)}${target.hash}`
}

export function noteResource(value: string, source?: NoteSource): string | undefined {
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) return value
  if (/^https:\/\//i.test(value)) {
    try { const url = new URL(value); if (!url.username && !url.password) return url.href } catch { return }
    return
  }
  if (!source) return
  const target = relativeNotePath(value, source.path)
  if (!target || !RESOURCE_EXTENSIONS.test(target.path)) return
  if (isOfflineApp && source.base === window.location.origin) return localAssetUrl(source.projectId, target.path)
  const access=source.assetToken?`?access=${encodeURIComponent(source.assetToken)}`:''
  return `${source.base}/api/note-projects/${encodeURIComponent(source.projectId)}/asset/${target.path.split('/').map(encodeURIComponent).join('/')}${access}${target.hash}`
}
