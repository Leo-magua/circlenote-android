import { useEffect,useRef,useState } from 'react'
import type { NoteAnnotation } from '../lib/noteAnnotations'
import type { NoteSource } from '../lib/noteResources'
import { AnnotationSync } from '../lib/annotationSync'
import type { SyncStatus } from '../lib/annotationSync'
import { annotationIO,githubAnnotationIO,primarySyncAnnotationIO,registerAnnotationSync,remoteAnnotations } from '../services/annotations'
import type { GitHubAnnotationTarget } from '../services/annotations'

export function useAnnotationSync(key:string,source:NoteSource|undefined,version:string|null,annotations:NoteAnnotation[],onChange:(next:NoteAnnotation[])=>void,githubTarget?:GitHubAnnotationTarget){
 const base=source?.base,projectId=source?.projectId,path=source?.path,connectorId=source?.connectorId,readOnly=source?.readOnly
 const ghSourceId=githubTarget?.sourceId,ghName=githubTarget?.name,ghConnected=githubTarget?.connected,ghPrimary=Boolean(githubTarget?.primarySync)
 const githubEnabled=Boolean(ghSourceId&&ghName&&ghConnected)
 const [status,setStatus]=useState<SyncStatus>({state:'loading'}),sync=useRef<AnnotationSync|null>(null),initial=useRef(annotations),changed=useRef(onChange);initial.current=annotations;changed.current=onChange
 useEffect(()=>{
  if(ghSourceId&&ghName&&ghConnected){
   const io=ghPrimary
    ? primarySyncAnnotationIO(ghName,ghConnected,key)
    : githubAnnotationIO({sourceId:ghSourceId,name:ghName,connected:ghConnected},key)
   const controller=new AnnotationSync(io,localStorage,key+':annotation-journal.v1',initial.current,next=>changed.current(next),setStatus)
   sync.current=controller
   void controller.start().then(()=>controller.flush()).catch(()=>{})
   const refresh=()=>{if(!document.hidden)void controller.refresh().catch(()=>{})}
   const onVisibility=()=>{if(document.hidden)void controller.flush().catch(()=>{});else refresh()}
   document.addEventListener('visibilitychange',onVisibility)
   window.addEventListener('focus',refresh)
   window.addEventListener('online',refresh)
   return()=>{
    document.removeEventListener('visibilitychange',onVisibility)
    window.removeEventListener('focus',refresh)
    window.removeEventListener('online',refresh)
    void controller.flush().catch(()=>{})
    controller.close()
    if(sync.current===controller)sync.current=null
   }
  }
  if(!base||!projectId||!path||connectorId===undefined)return
  const target={base,projectId,path,connectorId,readOnly};if(!remoteAnnotations(target))return
  const controller=new AnnotationSync(annotationIO(target,version,key),localStorage,key+':annotation-journal.v1',initial.current,next=>changed.current(next),setStatus);sync.current=controller
  const unregister=registerAnnotationSync(target,version,controller)
  void controller.start().then(()=>controller.flush()).catch(()=>{})
  const refresh=()=>{void controller.refresh().catch(()=>{})},interval=window.setInterval(refresh,8000)
  window.addEventListener('focus',refresh);window.addEventListener('online',refresh)
  return()=>{window.clearInterval(interval);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);unregister();controller.close();if(sync.current===controller)sync.current=null}
 },[key,base,projectId,path,connectorId,version,readOnly,ghSourceId,ghName,ghConnected,ghPrimary])
 useEffect(()=>{
  try{sync.current?.update(annotations)}catch(e){queueMicrotask(()=>setStatus({state:'error',message:e instanceof Error?e.message:'批注保存失败'}))}
  const delay=githubEnabled?2200:450
  const timer=window.setTimeout(()=>{void sync.current?.flush().catch(()=>{})},delay)
  return()=>window.clearTimeout(timer)
 },[annotations,githubEnabled])
 return {enabled:githubEnabled||remoteAnnotations(source),status,retry:()=>sync.current?.refresh(),useServer:()=>sync.current?.useServer()}
}
