import { useEffect,useRef,useState } from 'react'
import type { NoteAnnotation } from '../lib/noteAnnotations'
import type { NoteSource } from '../lib/noteResources'
import { AnnotationSync } from '../lib/annotationSync'
import type { SyncStatus } from '../lib/annotationSync'
import { annotationIO,registerAnnotationSync,remoteAnnotations } from '../services/annotations'
export function useAnnotationSync(key:string,source:NoteSource|undefined,version:string|null,annotations:NoteAnnotation[],onChange:(next:NoteAnnotation[])=>void){
 const base=source?.base,projectId=source?.projectId,path=source?.path,connectorId=source?.connectorId,readOnly=source?.readOnly
 const [status,setStatus]=useState<SyncStatus>({state:'loading'}),sync=useRef<AnnotationSync|null>(null),initial=useRef(annotations),changed=useRef(onChange);changed.current=onChange
 useEffect(()=>{
  if(!base||!projectId||!path||connectorId===undefined)return
  const target={base,projectId,path,connectorId,readOnly};if(!remoteAnnotations(target))return
  const controller=new AnnotationSync(annotationIO(target,version,key),localStorage,key+':annotation-journal.v1',initial.current,next=>changed.current(next),setStatus);sync.current=controller
  const unregister=registerAnnotationSync(target,version,controller)
  void controller.start().then(()=>controller.flush()).catch(()=>{})
  const refresh=()=>{void controller.refresh().catch(()=>{})},interval=window.setInterval(refresh,8000)
  window.addEventListener('focus',refresh);window.addEventListener('online',refresh)
  return()=>{window.clearInterval(interval);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);unregister();controller.close();if(sync.current===controller)sync.current=null}
 },[key,base,projectId,path,connectorId,version,readOnly])
 useEffect(()=>{
  try{sync.current?.update(annotations)}catch(e){queueMicrotask(()=>setStatus({state:'error',message:e instanceof Error?e.message:'批注保存失败'}))}
  const timer=window.setTimeout(()=>{void sync.current?.flush().catch(()=>{})},450)
  return()=>window.clearTimeout(timer)
 },[annotations])
 return {enabled:remoteAnnotations(source),status,retry:()=>sync.current?.refresh(),useServer:()=>sync.current?.useServer()}
}
