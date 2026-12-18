import type { DemoNote } from '../data/demo'

export interface GitHubSource {
  id: string
  repo: string
  branch: string
  folder: string
  label: string
  connected: boolean
  files: {name:string; draft:boolean; cached:boolean}[]
  error?: string
}

export function directoryNotes(source: GitHubSource): DemoNote[] {
  return source.files.map(file => {
    const parts = file.name.split('/')
    const title = parts.pop()!
    const state = file.draft ? '有草稿' : source.connected && !source.error ? 'GitHub'
      : file.cached ? '离线可读' : '尚未缓存'
    return { id: 'github:' + source.id + '/' + file.name, connectorId: source.id,
      title: title.replace(/\.html$/i, ''), real:true, editable:true, folders: parts, original: '', path: file.name, updated: state, ext: '.html' }
  })
}
