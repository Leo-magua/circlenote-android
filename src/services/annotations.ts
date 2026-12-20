import { projectPages } from '../hooks/useProjectPages'
import { notebookSync } from '../hooks/useNotebookSync'
import { isOfflineApp } from '../lib/nativeOffline'
import { AnnotationSync } from '../lib/annotationSync'
import type { AnnotationChange,AnnotationIO,AnnotationState } from '../lib/annotationSync'
import type { NoteAnnotation } from '../lib/noteAnnotations'
import type { NoteSource } from '../lib/noteResources'
import type { Connector } from '../data/demo'
import { connectorBase,resolveProject } from './connectors'
import { connectorRequest } from './connectorRequest'
export interface GitHubAnnotationTarget { sourceId:string; name:string; connected:boolean; primarySync?:boolean }
export interface GitHubAnnotationApi {
 readAnnotations(args:{id:string;name:string;force?:boolean}):Promise<AnnotationState>
 writeAnnotations(args:{id:string;name:string;changes:AnnotationChange[];importLegacy?:boolean}):Promise<AnnotationState>
}
export interface PrimarySyncAnnotationApi {
 readAnnotations(args:{path:string;force?:boolean}):Promise<AnnotationState>
 writeAnnotations(args:{path:string;changes:AnnotationChange[];importLegacy?:boolean}):Promise<AnnotationState>
}
export const remoteAnnotations=(source?:NoteSource)=>!!source&&!source.readOnly&&(!isOfflineApp||source.base!==window.location.origin)
export function primarySyncAnnotationIO(path:string,connected:boolean,key:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage,api:PrimarySyncAnnotationApi=notebookSync):AnnotationIO{
 const marker=key+':primary-sync-annotations-migrated.v1'
 const read=(force=false)=>api.readAnnotations({path,force})
 const write=(changes:AnnotationChange[],importLegacy=false)=>api.writeAnnotations({path,changes,importLegacy})
 return {
  read:()=>read(true),
  write:(changes:AnnotationChange[])=>write(changes),
  load:async(legacy:NoteAnnotation[])=>{
   if(storage.getItem(marker)!=='1'&&legacy.length&&connected){
    const state=await write(legacy.map(value=>({id:value.id,expected:null,value})),true)
    storage.setItem(marker,'1')
    return state
   }
   return read(false)
  }
 }
}
export function githubAnnotationIO(target:GitHubAnnotationTarget,key:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage,api:GitHubAnnotationApi=projectPages):AnnotationIO{
 const marker=key+':github-annotations-migrated.v1'
 const read=(force=false)=>api.readAnnotations({id:target.sourceId,name:target.name,force})
 const write=(changes:AnnotationChange[],importLegacy=false)=>api.writeAnnotations({id:target.sourceId,name:target.name,changes,importLegacy})
 return {
  read:()=>read(true),
  write:(changes:AnnotationChange[])=>write(changes),
  load:async(legacy:NoteAnnotation[])=>{
   if(storage.getItem(marker)!=='1'&&legacy.length&&target.connected){
    const state=await write(legacy.map(value=>({id:value.id,expected:null,value})),true)
    storage.setItem(marker,'1')
    return state
   }
   return read(false)
  }
 }
}
export function annotationIO(source:NoteSource,versionId:string|null,key:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage){
 const version=versionId??'original',marker=key+':annotations-migrated.v1'
 const read=()=>connectorRequest<AnnotationState>(source.base,'/api/circlenote/annotations?'+new URLSearchParams({projectId:source.projectId,path:source.path,versionId:version}))
 const write=(changes:AnnotationChange[],importLegacy=false)=>connectorRequest<AnnotationState>(source.base,'/api/circlenote/annotations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:source.projectId,path:source.path,versionId:version,changes,importLegacy})})
 return {read,write:(changes:AnnotationChange[])=>write(changes),load:async(legacy:NoteAnnotation[])=>{if(storage.getItem(marker)!=='1'&&legacy.length){const state=await write(legacy.map(value=>({id:value.id,expected:null,value})),true);storage.setItem(marker,'1');return state}return read()}}
}
const active=new Map<string,AnnotationSync>()
const identity=(source:NoteSource,version:string|null)=>JSON.stringify([source.base,source.projectId,source.path,version])
export function registerAnnotationSync(source:NoteSource,version:string|null,sync:AnnotationSync){const key=identity(source,version);active.set(key,sync);return()=>{if(active.get(key)===sync)active.delete(key)}}
export async function flushRemoteAnnotations(base:string,projectId:string,path:string,version:string|null){await active.get(identity({base,projectId,path,connectorId:''},version))?.flush()}
/** Scan only known source prefixes. Server import skips existing IDs and deletion tombstones. */
export async function migrateAnnotationSessions(connectors:Connector[],storage:Storage=localStorage):Promise<string[]>{
 const errors:string[]=[]
 for(const connector of connectors){
  if(connector.type==='云端目录')continue
  const base=connectorBase(connector);if(isOfflineApp&&base===window.location.origin)continue
  const prefix=`circlenote.interaction.v1:${base}:${connector.id}:`
  const keys=Array.from({length:storage.length},(_,i)=>storage.key(i)).filter((key):key is string=>!!key&&key.startsWith(prefix)&&!key.includes(':annotations-migrated.v1')&&!key.endsWith(':annotation-journal.v1')&&!key.endsWith(':annotation-journal.v1.backup'))
  const pending=keys.filter(key=>{
   if(storage.getItem(key+':annotations-migrated.v1')==='1')return false
   try{const session=JSON.parse(storage.getItem(key)||'null');return Array.isArray(session?.annotations)&&session.annotations.length>0}catch{return false}
  })
  if(!pending.length)continue
  try{
   const project=await resolveProject(connector)
   for(const key of pending){
    try{if(storage.getItem(key+':annotations-migrated.v1')==='1')continue
     const session=JSON.parse(storage.getItem(key)||'null');if(!Array.isArray(session?.annotations)||!session.annotations.length)continue
     const ref=key.slice(prefix.length),match=/@([a-f0-9]{32})$/.exec(ref),path=match?ref.slice(0,-33):ref
     await annotationIO({base,projectId:project.id,path,connectorId:connector.id},match?.[1]??null,key,storage).load(session.annotations)
    }catch{errors.push(connector.name)}
   }
  }catch{errors.push(connector.name)}
 }
 return [...new Set(errors)]
}
