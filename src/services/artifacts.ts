import { flushRemoteAnnotations } from './annotations'
import { connectorRequest } from './connectorRequest'
import { isOfflineApp, LocalNotebook } from '../lib/nativeOffline'
import type { Connector, DemoNote } from '../data/demo'
import { connectorBase, resolveProject } from './connectors'
export interface ArtifactVersion {id:string;number:number;parentId:string|null;restoredFrom:string|null;created:number;title:string;format:string;sha256:string;provenance:Record<string,unknown>}
export interface ArtifactLedger {currentId:string|null;versions:ArtifactVersion[]}
export interface ArtifactDetail extends ArtifactVersion {content:string;source:{projectId:string;path:string;content:string;format:string}}
export const emptyLedger:ArtifactLedger={currentId:null,versions:[]}
async function target(connector:Connector,path?:string) {
 if(connector.type==='云端目录')throw new Error('云目录仅供阅读，不支持写入或版本修订。')
 const base=connectorBase(connector)
 if(!isOfflineApp&&base!==window.location.origin)throw new Error('当前版本管理仅支持测试版网关接入的笔记来源。')
 const project=await resolveProject(connector)
 return {base,projectId:project.id,path}
}
async function request<T>(url:string,options:RequestInit={}):Promise<T> {
 const parsed=new URL(url)
 return connectorRequest<T>(parsed.origin,parsed.pathname+parsed.search,options,20000)
}
export async function listArtifacts(connector:Connector):Promise<Record<string,ArtifactLedger>> {
 const t=await target(connector)
 if(isOfflineApp&&t.base===window.location.origin)return (await LocalNotebook.artifactsList({projectId:t.projectId})).artifacts
 return (await request<{artifacts:Record<string,ArtifactLedger>}>(`${t.base}/api/circlenote/artifacts?projectId=${encodeURIComponent(t.projectId)}`)).artifacts
}
export async function readArtifact(connector:Connector,note:DemoNote,id:string) {
 const t=await target(connector,note.path)
 if(isOfflineApp&&t.base===window.location.origin)return LocalNotebook.artifactRead({projectId:t.projectId,path:t.path??'',versionId:id})
 return request<ArtifactDetail>(`${t.base}/api/circlenote/artifacts/${encodeURIComponent(id)}?projectId=${encodeURIComponent(t.projectId)}&path=${encodeURIComponent(t.path??'')}`)
}
export async function saveArtifact(connector:Connector,note:DemoNote,body:{requestId:string;expectedCurrent:string|null;parentId?:string|null;restoreFrom?:string;content?:string;format?:string;expectedContent?:string;updateSource?:boolean;expectedSource?:string;annotationSession?:string;title?:string;provenance?:Record<string,unknown>}) {
 const t=await target(connector,note.path)
 await flushRemoteAnnotations(t.base,t.projectId,t.path??'',body.parentId??null)
 if(isOfflineApp&&t.base===window.location.origin)return LocalNotebook.artifactSave({...body,projectId:t.projectId,path:t.path??''})
 return request<{version:ArtifactVersion;ledger:ArtifactLedger}>(`${t.base}/api/circlenote/artifacts`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,captureSource:true,projectId:t.projectId,path:t.path})})
}

/** A dedicated generation saves only a single completed HTML document. */
export function generatedHtml(text:string):string {
 const blocks=Array.from(text.matchAll(/```(?:html|htm)\s*\n([\s\S]*?)\n```/gi))
 if(blocks.length!==1 || !/<html[\s>][\s\S]*<\/html\s*>/i.test(blocks[0][1]))throw new Error('AI 未返回一个完整 HTML 文档。没有创建版本，可继续对话或手动保存。')
 return blocks[0][1].trim()
}

export async function rollbackArtifact(connector:Connector,note:DemoNote,body:{requestId:string;expectedCurrent:string|null;versionId:string}) {
 const t=await target(connector,note.path)
 if(isOfflineApp&&t.base===window.location.origin)return LocalNotebook.artifactActivate({...body,projectId:t.projectId,path:t.path??''})
 return request<{version:ArtifactVersion;ledger:ArtifactLedger}>(`${t.base}/api/circlenote/artifacts/activate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,projectId:t.projectId,path:t.path})})
}
