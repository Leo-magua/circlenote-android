import { useCallback, useEffect, useRef, useState } from 'react'
import { isHermesApp } from '../lib/embeddedHermes'
import { registerPlugin } from '@capacitor/core'
import type { CloudProvider, GitHubSource } from '../lib/githubDirectory'
import type { AnnotationChange, AnnotationState } from '../lib/annotationSync'

export type ProjectTarget = {id:string; name:string}
export type ProjectRead = {
  html:string
  sha:string
  status:string
  connected:boolean
  provider?:CloudProvider
  autoSync?:boolean
  draft?:{base:string;html:string}
}
export const projectPages = registerPlugin<{
  directories(args: {refresh: boolean; force?: boolean}): Promise<{sources: GitHubSource[]}>
  read(args: ProjectTarget & {force?: boolean}): Promise<ProjectRead>
  create(args: ProjectTarget & {content: string}): Promise<{name:string; sha:string}>
  deleteNote(args: ProjectTarget & {sha?: string}): Promise<{deleted:boolean; commit:string}>
  stage(args: ProjectTarget & {base:string;html?:string}): Promise<void>
  publish(args: ProjectTarget & {base:string;html:string;silent?:boolean}): Promise<{sha:string;cancelled?:boolean}>
  syncPending(): Promise<{synced:number;conflicts:number;failed:number}>
  readAnnotations(args: ProjectTarget & {force?: boolean}): Promise<AnnotationState>
  writeAnnotations(args: ProjectTarget & {changes: AnnotationChange[]; importLegacy?: boolean}): Promise<AnnotationState>
  save(args: {id?:string; provider?:CloudProvider; repo?:string; branch?:string; endpoint?:string; folder:string; label:string; autoSync?:boolean}): Promise<void>
  connect(args: {id:string}): Promise<void>
  disconnect(args: {id:string; remove:boolean}): Promise<void>
}>('ProjectPages')

export function useProjectPages(sync = true, onSynced?: () => void) {
  const [sources, setSources] = useState<GitHubSource[]>([])
  const [error, setError] = useState('')
  const seq = useRef(0)
  const onSyncedRef = useRef(onSynced)
  useEffect(() => { onSyncedRef.current = onSynced }, [onSynced])
  const refresh = useCallback(async (online = true, force = false) => {
    if (!isHermesApp) return
    const ticket = ++seq.current
    try {
      const { sources } = await projectPages.directories({refresh:online, force})
      if (ticket === seq.current) { setSources(sources); setError('') }
      return sources.some(source => source.connected)
    } catch {
      if (ticket === seq.current) setError('云端目录读取失败，请刷新后重试。')
    }
  }, [])
  const syncAndRefresh = useCallback(async (force = true) => {
    if (!isHermesApp) return
    const res = await projectPages.syncPending().catch(() => null)
    if (res && res.synced > 0) onSyncedRef.current?.()
    await refresh(true, force)
  }, [refresh])
  useEffect(() => {
    if (!isHermesApp) return
    let live = true
    const load = async () => {
      if (document.hidden) return
      const connected = await refresh(false)
      if (live && sync && connected && navigator.onLine) {
        const res = await projectPages.syncPending().catch(() => null)
        if (live && res && res.synced > 0) onSyncedRef.current?.()
        if (live) await refresh()
      }
    }
    void load()
    document.addEventListener('visibilitychange',load)
    window.addEventListener('online',load)
    return () => {
      live = false
      document.removeEventListener('visibilitychange',load)
      window.removeEventListener('online',load)
    }
  }, [refresh,sync])
  return {sources,refresh,syncAndRefresh,error}
}
