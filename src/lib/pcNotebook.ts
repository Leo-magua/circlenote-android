import { isOfflineApp } from './nativeOffline'
import type { Connector } from '../data/demo'

// Personal builds point to an existing private gateway. Regular builds keep their configured sources.
export const pcBase = isOfflineApp ? import.meta.env?.VITE_PC_NOTEBOOK_URL?.replace(/\/+$/, '') : undefined
const archiveKey = 'circlenote.phone-archive'
export const inPhoneArchive = !!pcBase && sessionStorage.getItem(archiveKey) === '1'
export const pcNotebook: Connector | undefined = pcBase && !inPhoneArchive ? {
  id: 'personal-pc-projects', projectId: '项目脉络', path: '项目脉络',
  name: '项目脉络 · 电脑原件', type: '本地服务', address: pcBase, port: '',
} : undefined
export function switchNotebook() {
  if (inPhoneArchive) sessionStorage.removeItem(archiveKey)
  else sessionStorage.setItem(archiveKey, '1')
  location.replace(inPhoneArchive ? '/timeline' : '/')
}
