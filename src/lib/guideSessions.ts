/** Copy archived guide sessions before the new path can be opened; retain the old keys as backups. */
export function copyGuideSessions(storage: Pick<Storage, 'length'|'key'|'getItem'|'setItem'>, base: string, connectorId: string, moves?: Record<string,string>) {
  if (!moves) return
  const keys = Array.from({length: storage.length}, (_, i) => storage.key(i)).filter((key): key is string => key !== null)
  const prefix = `circlenote.interaction.v1:${base}:${connectorId}:`
  for (const [from, to] of Object.entries(moves)) {
    if (!from.startsWith('00-开始使用') || !from.endsWith('.html') || !to.startsWith('历史资料/使用指南/') || to.includes('..')) continue
    const old = prefix + from, next = prefix + to
    for (const key of keys) {
      if (key !== old && !key.startsWith(old + ':')) continue
      const target = next + key.slice(old.length), content = storage.getItem(key)
      if (content !== null && storage.getItem(target) === null) storage.setItem(target, content)
    }
  }
}
