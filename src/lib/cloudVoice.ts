import { registerPlugin } from '@capacitor/core'

export const isCloudVoiceApp = import.meta.env?.VITE_CLOUD_VOICE === '1'
export type CloudProvider = 'stepfun' | 'volcengine'
export interface CloudProfile {
  provider: CloudProvider; region: 'cn' | 'global'; model: string
  authMode: 'apiKey' | 'appAccess'; appId: string; hotwords: string
  keyConfigured: boolean; accessConfigured: boolean; endpoint: string
}
export interface CloudSettings { active: CloudProvider; profiles: Record<CloudProvider, CloudProfile> }
interface CloudPlugin {
  getSettings(): Promise<CloudSettings>
  saveSettings(args: Omit<CloudProfile, 'keyConfigured' | 'accessConfigured' | 'endpoint'> & {apiKey: string; accessKey: string}): Promise<CloudSettings>
  clearCredentials(args: {provider: CloudProvider}): Promise<CloudSettings>
  transcribe(args: {provider: CloudProvider; audioBase64: string}): Promise<{text: string; elapsedMs: number; provider: CloudProvider; model: string}>
  cancel(): Promise<void>
}
export const CloudAsr = registerPlugin<CloudPlugin>('CloudAsr')
export function cloudConfigured(profile: CloudProfile) {
  return profile.provider === 'stepfun' || profile.authMode === 'apiKey'
    ? profile.keyConfigured : profile.accessConfigured && !!profile.appId
}
export async function cloudVoiceReady() {
  const settings = await CloudAsr.getSettings()
  if (!cloudConfigured(settings.profiles[settings.active])) throw new Error('请先到设置 → 云端语音填写服务凭证。')
  return settings.active
}
export async function cloudVoiceTranscribe(blob: Blob, signal: AbortSignal) {
  const provider = await cloudVoiceReady()
  if (signal.aborted) return null
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  if (signal.aborted) return null
  const cancel = () => { void CloudAsr.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, {once: true})
  try {
    const result = await CloudAsr.transcribe({provider, audioBase64: btoa(binary)})
    if (signal.aborted) return null
    if (!result.text?.trim()) throw new Error('云端没有识别到文字，请重试。')
    return result
  } finally { signal.removeEventListener('abort', cancel) }
}
