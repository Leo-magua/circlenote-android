import { CapacitorHttp } from '@capacitor/core'
import { isOfflineApp } from '../lib/nativeOffline'

/** The Android app only allows HTTPS for remote services. */
export function remoteServiceError(base: string): string | null {
  const url = new URL(base)
  if (isOfflineApp && url.protocol === 'http:') {
    return '此安装包尚未允许这个 HTTP 主机，请使用 HTTPS 服务地址。'
  }
  return null
}

/** APK remote requests use Android networking; local notebooks never reach this function. */
export async function connectorRequest<T>(base: string, path: string, options: RequestInit = {}, timeout = 12000): Promise<T> {
  const controller = new AbortController()
  const cancel = () => controller.abort(options.signal?.reason)
  if (options.signal?.aborted) cancel()
  else options.signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('连接超时，请检查网络、服务地址及服务是否在线；Mac Mini 来源还需连接 Tailscale。', 'TimeoutError')), timeout)
  let rejectAbort: (() => void) | undefined
  try {
    controller.signal.throwIfAborted()
    const endpointError = remoteServiceError(base)
    if (endpointError) throw new Error(endpointError)
    let status: number, payload: unknown
    if (isOfflineApp && base !== window.location.origin) {
      const aborted = new Promise<never>((_, reject) => {
        rejectAbort = () => reject(controller.signal.reason)
        controller.signal.addEventListener('abort', rejectAbort, { once: true })
      })
      const response = await Promise.race([CapacitorHttp.request({
        url: `${base}${path}`, method: options.method ?? 'GET',
        headers: { ...Object.fromEntries(new Headers(options.headers).entries()), 'Cache-Control': 'no-store' },
        data: options.body, responseType: 'json', connectTimeout: timeout, readTimeout: timeout,
        disableRedirects: true,
      }), aborted])
      status = response.status
      payload = response.data
      if (typeof payload === 'string') {
        try { payload = JSON.parse(payload) } catch { throw new Error('服务未返回连接器数据，请检查地址和端口。') }
      }
    } else {
      const response = await fetch(`${base}${path}`, { ...options, signal: controller.signal, cache: 'no-store',redirect:'error',credentials:'omit' })
      status = response.status
      payload = await response.json().catch(() => ({ error: '服务未返回连接器数据，请检查地址和端口。' }))
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('连接器返回了无效数据。')
    const error = 'error' in payload ? payload.error : undefined
    if (status < 200 || status >= 300 || error) throw new Error(typeof error === 'string' ? error : `请求失败：HTTP ${status}`)
    return payload as T
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', cancel)
    if (rejectAbort) controller.signal.removeEventListener('abort', rejectAbort)
  }
}
