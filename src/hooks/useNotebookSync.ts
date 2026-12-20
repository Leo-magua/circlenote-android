import { useCallback, useEffect, useRef, useState } from 'react'
import { registerPlugin } from '@capacitor/core'
import { isHermesApp } from '../lib/embeddedHermes'
import type { CloudProvider } from '../lib/githubDirectory'
import type { AnnotationChange, AnnotationState } from '../lib/annotationSync'

export interface NotebookSyncStatus {
  configured: boolean
  connected: boolean
  syncing: boolean
  lastSyncAt: number
  headSha: string
  lastError: string
  lastSummary: string
  id?: string
  provider?: CloudProvider
  label?: string
  repo?: string
  branch?: string
  endpoint?: string
  folder?: string
}

export interface NotebookSyncReport {
  pushed: number
  pulled: number
  deletedLocal: number
  deletedRemote: number
  conflicts: string[]
  errors: string[]
  localChanged: boolean
  changed: boolean
  headSha: string
  syncedAt: number
  status?: NotebookSyncStatus
}

export const notebookSync = registerPlugin<{
  status(): Promise<NotebookSyncStatus>
  configure(args: {
    provider: CloudProvider
    endpoint?: string
    repo?: string
    branch?: string
    folder?: string
    label?: string
  }): Promise<NotebookSyncStatus>
  connect(): Promise<NotebookSyncStatus & { report?: NotebookSyncReport }>
  disconnect(args: { remove: boolean }): Promise<NotebookSyncStatus>
  syncNow(args?: { force?: boolean }): Promise<NotebookSyncReport>
  readAnnotations(args: { path: string; force?: boolean }): Promise<AnnotationState>
  writeAnnotations(args: { path: string; changes: AnnotationChange[]; importLegacy?: boolean }): Promise<AnnotationState>
}>('NotebookSync')

export function formatSyncBadge(status: NotebookSyncStatus | null, syncing: boolean): string {
  if (!status?.configured) return ''
  const name = status.provider === 'vault' ? '私有云' : 'GitHub'
  if (!status.connected) return `${name}未连接`
  if (syncing || status.syncing) return `同步中…`
  if (status.lastError) return `待同步 · ${name}`
  return `已同步 · ${name}`
}

export function useNotebookSync(onLocalChange?: () => void) {
  const [status, setStatus] = useState<NotebookSyncStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const onChangeRef = useRef(onLocalChange)
  const inFlight = useRef(false)
  useEffect(() => { onChangeRef.current = onLocalChange }, [onLocalChange])

  const loadStatus = useCallback(async () => {
    if (!isHermesApp) return null
    try {
      const next = await notebookSync.status()
      setStatus(next)
      setError(next.lastError || '')
      return next
    } catch {
      return null
    }
  }, [])

  const syncNow = useCallback(async (force = false) => {
    if (!isHermesApp || inFlight.current) return null
    inFlight.current = true
    setSyncing(true)
    try {
      const current = await notebookSync.status()
      setStatus(current)
      if (!current.connected) return null
      if (!navigator.onLine) {
        setError('当前离线，恢复网络后自动同步')
        return null
      }
      const report = await notebookSync.syncNow({ force })
      if (report.status) setStatus(report.status)
      setError(report.errors?.[0] ?? '')
      if (report.localChanged) onChangeRef.current?.()
      return report
    } catch (e) {
      setError(e instanceof Error ? e.message : '云端同步暂不可用，本机笔记已保留')
      return null
    } finally {
      inFlight.current = false
      setSyncing(false)
    }
  }, [])

  useEffect(() => {
    if (!isHermesApp) return
    let alive = true
    const trigger = () => {
      if (document.hidden) return
      void syncNow(false)
    }
    void notebookSync.status().then(st => {
      if (!alive) return
      setStatus(st)
      setError(st.lastError || '')
      if (st.connected && navigator.onLine && !document.hidden) void syncNow(false)
    }).catch(() => {})
    document.addEventListener('visibilitychange', trigger)
    window.addEventListener('online', trigger)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', trigger)
      window.removeEventListener('online', trigger)
    }
  }, [syncNow])

  return { status, syncing, error, loadStatus, syncNow }
}
