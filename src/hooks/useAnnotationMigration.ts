import { useEffect } from 'react'
import type { Connector } from '../data/demo'
import { migrateAnnotationSessions } from '../services/annotations'

/** Legacy imports are best-effort; an unavailable notebook must not block local reading. */
export function useAnnotationMigration(connectors: Connector[], sourceState: string) {
  useEffect(() => {
    let live = true, running = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function run() {
      if (!live || running || document.hidden) return
      clearTimeout(timer); running = true
      try {
        const failed = await migrateAnnotationSessions(connectors)
        if (live && failed.length) timer = setTimeout(() => void run(), 30000)
      } catch {
        if (live) timer = setTimeout(() => void run(), 30000)
      } finally { running = false }
    }
    const retry = () => { void run() }
    retry()
    window.addEventListener('online', retry)
    window.addEventListener('focus', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      live = false; clearTimeout(timer)
      window.removeEventListener('online', retry)
      window.removeEventListener('focus', retry)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [connectors, sourceState])
}
