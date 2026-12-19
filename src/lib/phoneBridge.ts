import { Capacitor, registerPlugin } from '@capacitor/core'
import { isOfflineApp } from './nativeOffline'

const bridge = registerPlugin<{ show(args: {projectId?: string; path?: string}): Promise<void> }>('PhoneBridge')
export const phoneBridgeAvailable = isOfflineApp && Capacitor.isPluginAvailable('PhoneBridge')

export async function showPhoneBridge(projectId?: string, path?: string) {
  try { await bridge.show({projectId, path}) }
  catch { window.alert('无法打开连接面板，请确认已安装新版应用并重新打开本地笔记。') }
}
