import { useSyncExternalStore } from 'react'
export const VOICE_INPUT_KEY = 'circlenote.voice-input-visible.v1'
const EVENT = 'circlenote:voice-input-preference'
function read() { try { return localStorage.getItem(VOICE_INPUT_KEY) === '1' } catch { return false } }
function subscribe(update: () => void) {
  window.addEventListener(EVENT, update); window.addEventListener('storage', update)
  return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', update) }
}
export function useVoiceInputVisible() { return useSyncExternalStore(subscribe, read, () => false) }
export function setVoiceInputVisible(visible: boolean) {
  localStorage.setItem(VOICE_INPUT_KEY, visible ? '1' : '0')
  window.dispatchEvent(new Event(EVENT))
}
