import { registerPlugin } from '@capacitor/core'

const journalLinks = registerPlugin<{ openMessage(args: {url: string}): Promise<void> }>('JournalLinks')
export function openJournalMessage(url: string): boolean {
  if (!/^https:\/\/applink\.feishu\.cn\/client\/chat\/open\?openChatId=oc_[a-f0-9]{32}&position=[0-9]{1,12}$/.test(url)) return false
  void journalLinks.openMessage({ url }).catch(() => { window.open(url, '_blank', 'noopener,noreferrer') })
  return true
}
