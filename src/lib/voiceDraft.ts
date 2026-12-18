import { appendVoiceText } from './voiceSegments'

export type VoiceGesture = 'up' | 'cancel' | null
export interface VoiceSelection { source:string; start:number; end:number }

/** Dominant axis decides diagonal drags; both targets remain stationary. */
export function voiceGesture(dx:number,dy:number):VoiceGesture {
  if (Math.max(-dx,-dy)<44) return null
  return -dx>=-dy ? 'cancel' : 'up'
}

/** Insert a new recording at the selected draft range, retaining typed newlines. */
export function mergeVoiceDraft({source,start,end}:VoiceSelection,text:string) {
  const from=Math.max(0,Math.min(source.length,start))
  const to=Math.max(from,Math.min(source.length,end))
  const prefix=appendVoiceText(source.slice(0,from),text)
  return {text:appendVoiceText(prefix,source.slice(to)),cursor:prefix.length}
}

export interface VoiceViewport {left:number;top:number;width:number;height:number}
export function voicePanelBounds(host:{left:number;right:number;top:number;bottom:number},view:VoiceViewport) {
  const left=Math.max(view.left+12,host.left+12)
  const right=Math.min(view.left+view.width-12,host.right-12)
  const bottom=Math.min(view.top+view.height-12,host.bottom-12)
  const width=Math.max(0,Math.min(390,right-left))
  return {left:Math.max(left,right-width),top:Math.max(host.top+8,view.top+8),bottom,width}
}
