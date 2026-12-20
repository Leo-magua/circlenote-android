import type { DemoNote } from '../data/demo'

export type CloudProvider = 'github' | 'vault'

export interface GitHubFileEntry {
  name: string
  draft: boolean
  cached: boolean
  sha?: string
}

export interface GitHubSource {
  id: string
  repo: string
  branch: string
  folder: string
  label: string
  provider?: CloudProvider
  endpoint?: string
  autoSync?: boolean
  connected: boolean
  headSha?: string
  syncedAt?: number
  files: GitHubFileEntry[]
  error?: string
}

const GITHUB_NOTE_EXT = /\.(html|md|markdown|txt)$/i

export function isVaultSource(source?: Pick<GitHubSource, 'provider'> | CloudProvider): boolean {
  if (!source) return false
  return typeof source === 'string' ? source === 'vault' : source.provider === 'vault'
}

export function cloudProviderLabel(source?: Pick<GitHubSource, 'provider'> | CloudProvider): string {
  return isVaultSource(source) ? '私有云' : 'GitHub'
}

export function githubNoteExt(path: string): string {
  const leaf = path.split('/').pop() ?? ''
  const match = GITHUB_NOTE_EXT.exec(leaf)
  return match ? match[0].toLowerCase() : '.html'
}

export function stripGitHubNoteExt(filename: string): string {
  return filename.replace(GITHUB_NOTE_EXT, '')
}

export function parseGitHubRepoInput(raw: string): string {
  const trimmed = raw.trim()
  const urlMatch = /^(?:https?:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:[/?#].*)?$/i.exec(trimmed)
  if (urlMatch) return urlMatch[1]
  return trimmed.replace(/\.git$/i, '').replace(/\/+$/, '')
}

export function normalizeVaultEndpointInput(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

export function normalizeGitHubNotePath(raw: string): string {
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, '')
  if (!trimmed) return ''
  return GITHUB_NOTE_EXT.test(trimmed) ? trimmed : `${trimmed}.md`
}

export function initialGitHubNoteContent(path: string): string {
  const ext = githubNoteExt(path)
  const title = stripGitHubNoteExt(path.split('/').pop() ?? '未命名笔记')
  if (ext === '.html') {
    const escaped = title.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!))
    return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped}</title><style>body{font:16px/1.85 system-ui,sans-serif;max-width:760px;margin:auto;padding:24px;overflow-wrap:anywhere;white-space:pre-wrap}img{max-width:100%;height:auto}</style></head><body data-circlenote-page="1"></body></html>`
  }
  if (ext === '.txt') return `${title}\n\n`
  return `# ${title}\n\n`
}

export function directoryNotes(source: GitHubSource): DemoNote[] {
  const provider = cloudProviderLabel(source)
  return source.files.map(file => {
    const parts = file.name.split('/')
    const leaf = parts.pop()!
    const ext = githubNoteExt(leaf)
    const state = file.draft ? '有草稿' : source.connected && !source.error ? provider
      : file.cached ? '离线可读' : '尚未缓存'
    return {
      id: 'github:' + source.id + '/' + file.name,
      connectorId: source.id,
      title: stripGitHubNoteExt(leaf),
      real: true,
      editable: true,
      folders: parts,
      original: '',
      path: file.name,
      updated: state,
      ext,
    }
  })
}
