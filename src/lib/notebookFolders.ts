// The shared Vault mount stays the same on both clients. Only paths inside it are grouped.
const webFolder = 'CogniHub'
export const phoneFolder = '手机笔记'

export function usesSourceFolders(source?: { provider?: string; folder?: string; connected: boolean } | null) {
  return source?.connected === true && source.provider === 'vault' && source.folder === webFolder
}

// Old clients can still write at the root. Group those entries for display without
// changing their actual paths, note IDs, search results or sync keys.
export function sourceFolders(folders: string[]) {
  return folders[0] === webFolder || folders[0] === phoneFolder ? folders : [phoneFolder, ...folders]
}

export function phoneNotePath(path: string) {
  const folders = path.split('/')
  const filename = folders.pop()!
  return [...sourceFolders(folders), filename].join('/')
}
