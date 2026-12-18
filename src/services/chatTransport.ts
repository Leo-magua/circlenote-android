import {isHermesApp,EmbeddedHermes,HERMES_LOCAL_ENDPOINT} from '../lib/embeddedHermes'
import {registerPlugin} from '@capacitor/core'
import {isOfflineApp} from '../lib/nativeOffline'
import {normalizeAiBase,readAiService,consumeNativeChat,chatSnapshot} from '../lib/remoteChat'
import type {NativeChatBridge,ChatSnapshot} from '../lib/remoteChat'
import {connectorRequest} from './connectorRequest'
import {parseSse,conversationId} from '../lib/chatSessions'
const NativeChat=registerPlugin<NativeChatBridge>('RemoteChat')
export function aiEndpoint(){
  if(isHermesApp)return HERMES_LOCAL_ENDPOINT
  if(!isOfflineApp)return window.location.origin
  const cfg=readAiService(localStorage)
  if(!cfg)throw new Error('请先到设置 → AI 服务连接填写并测试 Mac Mini 地址。')
  return cfg.base
}
export async function readyAiEndpoint(){
  if(isHermesApp){const config=await EmbeddedHermes.getSettings();if(!config.keyConfigured)throw new Error('请先到设置 → 内置 Hermes 填写模型 API Key。')}
  return aiEndpoint()
}
export function jobEndpoint(saved?:string){
  if(isHermesApp&&saved===HERMES_LOCAL_ENDPOINT)return saved
  if(!isOfflineApp)return saved&&saved!==window.location.origin?normalizeAiBase(saved):window.location.origin
  if(!saved)throw new Error('这条旧请求没有保存服务地址，请重试以创建新请求。')
  return normalizeAiBase(saved)
}
export async function aiStatus(base=aiEndpoint(),signal?:AbortSignal){
  if(isHermesApp&&base===HERMES_LOCAL_ENDPOINT)return EmbeddedHermes.status()
  const data=await connectorRequest<{providers:{id:string;available:boolean}[]}>(base,'/api/circlenote/interaction/status',{signal})
  if(!Array.isArray(data.providers)||!['hermes','codex'].every(id=>data.providers.some(p=>p.id===id&&typeof p.available==='boolean')))throw new Error('服务不是兼容的 CircleNote AI 网关，请检查地址和端口。')
  return data
}
export async function createChat(base:string,body:unknown){
  if(isHermesApp&&base===HERMES_LOCAL_ENDPOINT)return EmbeddedHermes.create({body})
  // Keep awaiting creation after a local stop so a late job id can still be cancelled.
  const data=await connectorRequest<{id:string}>(base,'/api/circlenote/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},15000)
  if(!/^[a-f0-9]{32}$/.test(data.id))throw new Error('AI 服务未返回有效的请求标识。')
  return data
}
export async function cancelChat(base:string,id:string){
  if(isHermesApp&&base===HERMES_LOCAL_ENDPOINT)return EmbeddedHermes.cancel({jobId:id})
  if(!/^[a-f0-9]{32}$/.test(id))return
  await connectorRequest(base,`/api/circlenote/chat/${id}/cancel`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'},10000)
}
export async function streamChat(base:string,id:string,signal:AbortSignal,onSnapshot:(data:ChatSnapshot)=>void){
  if(isHermesApp&&base===HERMES_LOCAL_ENDPOINT)return consumeNativeChat(EmbeddedHermes,base,id,conversationId(),signal,onSnapshot)
  if(isOfflineApp)return consumeNativeChat(NativeChat,base,id,conversationId(),signal,onSnapshot)
  const response=await fetch(`${base}/api/circlenote/chat/${id}/events`,{signal,cache:'no-store'})
  if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(data.error||'无法连接回复流；Mac Mini 服务可能已重启。')}
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',terminal=false
  try{
    while(!terminal){
      const {value,done}=await reader.read();buffer+=decoder.decode(value,{stream:!done})
      if(buffer.length>400000)throw new Error('AI 回复流超出大小限制。')
      const parsed=parseSse(buffer);buffer=parsed.rest
      for(const raw of parsed.events){const snapshot=chatSnapshot(JSON.parse(raw),id);onSnapshot(snapshot);if(snapshot.state!=='running'){terminal=true;break}}
      if(done&&!terminal)throw new Error('连接中断，已收到的回复保留，可点击重试。')
    }
  }finally{await reader.cancel().catch(()=>{})}
}
