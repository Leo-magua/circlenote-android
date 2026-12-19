import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { isHermesApp } from '../lib/embeddedHermes'

export interface UiStatus {
  active: number; pending: number; failed: number; last: number
  githubRepo: string; githubCredential: boolean; dedicated: boolean
  cloud: boolean; apkName: string; apkCode: number; apkBytes: number; apkError: boolean
  lastSource: 'cloud' | '' | 'github' | 'mirror'; githubNotice: string
  fetched: number; total: number; size: number; configured: boolean; endpoint: string; cancelled?: boolean
}

export const updater = registerPlugin<{
  connectGitHub(): Promise<UiStatus>
  forgetGitHub(): Promise<UiStatus>
  ready(): Promise<void>
  status(): Promise<UiStatus>
  check(params:{localOnly:boolean}): Promise<UiStatus>
  installApk(params:{version:number}): Promise<{permission:boolean}>
  addListener(event:'releaseChanged', listener:()=>void): Promise<PluginListenerHandle>
  applyUpdate(): Promise<void>
  importPackage(): Promise<UiStatus>
  setEndpoint(args:{base:string}): Promise<UiStatus>
}>('UiUpdates')
export const supportsUpdates = isHermesApp && Capacitor.isPluginAvailable('UiUpdates')
const interval = 15 * 60_000
let checking: Promise<UiStatus> | undefined
let checkingLocal = false

export function reportUpdateStatus(status: UiStatus) {
  window.dispatchEvent(new CustomEvent('circlenote:ui-update', {detail:status}))
  return status
}

export function checkUpdates(localOnly = false): Promise<UiStatus> {
  // A manual online check must not be satisfied by the background USB poll.
  if (checking && checkingLocal && !localOnly) {
    return checking.then(() => checkUpdates(false))
  }
  if (!checking) {
    checkingLocal = localOnly
    checking = updater.check({localOnly}).then(reportUpdateStatus).finally(() => { checking = undefined })
  }
  return checking
}

export function useUpdateStatus() {
  const [status, setStatus] = useState<UiStatus>()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!supportsUpdates) return
    let initial = true
    const receive = (e: Event) => {
      initial = false
      setStatus((e as CustomEvent<UiStatus>).detail)
      setUnavailable(false)
    }
    window.addEventListener('circlenote:ui-update', receive)
    void updater.status().then(value => { if (initial) setStatus(value) })
      .catch(() => { if (initial) setUnavailable(true) })
    return () => {
      initial = false
      window.removeEventListener('circlenote:ui-update', receive)
    }
  }, [])
  return {status, unavailable}
}

export function useUiUpdates() {
  useEffect(() => {
    if (!supportsUpdates) return
    let stopped = false
    let checkedAt = 0
    const check = () => {
      if (stopped || document.hidden) return
      const localOnly = !navigator.onLine || Date.now() - checkedAt < interval
      if (!localOnly) checkedAt = Date.now()
      void checkUpdates(localOnly).catch(() => {
        if (!stopped && !localOnly) void updater.status().then(reportUpdateStatus).catch(() => {})
      })
    }
    let timer: number | undefined
    let listener: Promise<PluginListenerHandle> | undefined
    let wake: number | undefined
    const changed = () => {
      window.clearTimeout(wake)
      wake = window.setTimeout(async () => {
        // A publication during a slow check must cause a second fetch.
        await checking?.catch(() => {})
        if (stopped || document.hidden) return
        checkedAt = 0
        check()
      }, 400)
    }
    // A trial is promoted only once the live React tree has rendered.
    const frame = requestAnimationFrame(() => {
      if (stopped || !document.querySelector('#root .demo-app')) return
      void updater.ready().then(() => {
        if (stopped) return
        listener = updater.addListener?.('releaseChanged', changed)
        check()
        timer = window.setInterval(check, 30000)
        document.addEventListener('visibilitychange', check)
        window.addEventListener('online', check)
      }).catch(() => {})
    })
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      window.clearTimeout(wake)
      void listener?.then(handle => handle.remove()).catch(() => {})
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [])
}
