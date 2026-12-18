import { useCallback, useEffect, useRef, useState } from 'react'
import { isHermesApp } from '../lib/embeddedHermes'
import { registerPlugin } from '@capacitor/core'
import type { GitHubSource } from '../lib/githubDirectory'

export type ProjectTarget = {id:string; name:string}
export type ProjectRead = {html:string; sha:string; status:string; connected:boolean; draft?:{base:string;html:string}}
export const projectPages = registerPlugin<{
  directories(args: {refresh: boolean}): Promise<{sources: GitHubSource[]}>
  read(args: ProjectTarget): Promise<ProjectRead>
  stage(args: ProjectTarget & {base:string;html?:string}): Promise<void>
  publish(args: ProjectTarget & {base:string;html:string}): Promise<{sha:string;cancelled?:boolean}>
  save(args: Pick<GitHubSource,'repo'|'folder'|'label'|'branch'> & {id?:string}): Promise<void>
  connect(args: {id:string}): Promise<void>
  disconnect(args: {id:string; remove:boolean}): Promise<void>
}>('ProjectPages')

export function useProjectPages(sync = true) {
  const [sources, setSources] = useState<GitHubSource[]>([])
  const [error, setError] = useState('')
  const seq = useRef(0)
  const refresh = useCallback(async (online = true) => {
    if (!isHermesApp) return
    const ticket = ++seq.current
    try {
      const { sources } = await projectPages.directories({refresh:online})
      if (ticket === seq.current) { setSources(sources); setError('') }
      return sources.some(source => source.connected)
    } catch {
      if (ticket === seq.current) setError('GitHub 目录读取失败，请刷新后重试。')
    }
  }, [])
  useEffect(() => {
    if (!isHermesApp) return
    let live = true
    const load = async () => {
      if (document.hidden) return
      const connected = await refresh(false)
      if (live && sync && connected && navigator.onLine) await refresh()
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
  return {sources,refresh,error}
}
