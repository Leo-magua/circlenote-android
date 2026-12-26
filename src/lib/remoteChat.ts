export const AI_SERVICE_KEY='circlenote.ai-service.v1'
export interface AiService {base:string}
/** Only an explicit service origin is stored. File paths and model credentials stay separate. */
export function normalizeAiBase(value:string):string {
  let url:URL
  try{url=new URL(value.trim())}catch{throw new Error('请输入完整的 Mac Mini 服务地址，包含 https:// 和端口。')}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!['','/'].includes(url.pathname))throw new Error('AI 服务地址只填写协议、主机和端口，不包含路径、账号或参数。')
  if(['localhost','127.0.0.1','[::1]','0.0.0.0'].includes(url.hostname))throw new Error('手机上的 localhost 指向手机自身，请填写手机能访问的 Mac Mini 地址。')
  if(url.protocol==='http:')throw new Error('这个 HTTP 主机不在安装包许可中，请使用 HTTPS。')
  return url.origin
}
export function readAiService(storage:Pick<Storage,'getItem'>):AiService|null {
  try{const data=JSON.parse(storage.getItem(AI_SERVICE_KEY)||'null');return data?.base?{base:normalizeAiBase(data.base)}:null}catch{return null}
}
export function saveAiService(storage:Pick<Storage,'setItem'>,base:string):AiService {
  const next={base:normalizeAiBase(base)};storage.setItem(AI_SERVICE_KEY,JSON.stringify(next));return next
}
export interface ChatSnapshot {id?:string;state:'running'|'completed'|'error'|'cancelled';text:string;status?:string;error?:string;version?:number;revision?:{content:string;format:string};createdNotes?:{path:string;projectId:string;saved:boolean}[]}
export function chatSnapshot(raw:unknown,jobId:string):ChatSnapshot {
  if(!raw||typeof raw!=='object')throw new Error('AI 服务返回了无效的回复。')
  const data=raw as ChatSnapshot
  if(data.id!==jobId||!['running','completed','error','cancelled'].includes(data.state)||typeof data.text!=='string'||data.text.length>60000||data.error!==undefined&&typeof data.error!=='string'||data.status!==undefined&&(typeof data.status!=='string'||data.status.length>120))throw new Error('AI 服务返回了无效的回复。')
  if(data.revision&&(typeof data.revision.content!=='string'||data.revision.content.length>1000000||!['.html','.md','.markdown','.txt'].includes(data.revision.format)))throw new Error('AI 修订数据无效，原文件保留。')
  if(data.createdNotes&&(!Array.isArray(data.createdNotes)||data.createdNotes.length>8||data.createdNotes.some(n=>!n||typeof n.path!=='string'||n.path.length>1024||n.projectId!=='CircleNote'||n.saved!==true)))throw new Error('AI 新建文件结果无效。')
  return data
}
export interface NativeChatBridge {
  addListener(name:'snapshot',listener:(data:{streamId:string;snapshot?:unknown;error?:string})=>void):Promise<{remove:()=>Promise<void>}>
  start(args:{base:string;jobId:string;streamId:string}):Promise<void>
  stopStream(args:{streamId:string}):Promise<void>
}
/** Register before starting native I/O; always detach only this request's listener. */
export async function consumeNativeChat(bridge:NativeChatBridge,base:string,jobId:string,streamId:string,signal:AbortSignal,onSnapshot:(data:ChatSnapshot)=>void):Promise<void> {
  let listener:Awaited<ReturnType<NativeChatBridge['addListener']>>|undefined,settled=false,resolveDone:()=>void=()=>{},rejectDone:(e:unknown)=>void=()=>{}
  const done=new Promise<void>((resolve,reject)=>{resolveDone=resolve;rejectDone=reject})
  const abort=()=>{if(!settled){settled=true;rejectDone(signal.reason??new DOMException('已停止','AbortError'))}}
  try{
    listener=await bridge.addListener('snapshot',data=>{
      if(settled||data.streamId!==streamId)return
      try{if(data.error)throw new Error(data.error);const snapshot=chatSnapshot(data.snapshot,jobId);onSnapshot(snapshot);if(snapshot.state!=='running'){settled=true;resolveDone()}}
      catch(e){settled=true;rejectDone(e)}
    })
    signal.addEventListener('abort',abort,{once:true})
    if(signal.aborted)abort()
    else void bridge.start({base,jobId,streamId}).catch(e=>{if(!settled){settled=true;rejectDone(e)}})
    await done
  }finally{settled=true;signal.removeEventListener('abort',abort);await listener?.remove().catch(()=>{});await bridge.stopStream({streamId}).catch(()=>{})}
}
