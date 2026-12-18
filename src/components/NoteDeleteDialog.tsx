import {useState} from 'react'
import {useNavigate} from 'react-router'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import {LocalNotebook} from '../lib/nativeOffline'
import {archiveDeletedSessions,restoreDeletedSessions} from '../lib/deletedNoteSessions'
import {connectorBase,loadFile,resolveProject} from '../services/connectors'
import type {Connector,DemoNote} from '../data/demo'
export interface DeleteTarget {note:DemoNote;connector:Connector}
export default function NoteDeleteDialog({target,onClose,onRefresh,selectedId}:{target:DeleteTarget|null;onClose:()=>void;onRefresh:()=>void;selectedId?:string}) {
 const navigate=useNavigate(),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [deleted,setDeleted]=useState<{path:string;receipt:string;projectId:string;connectorId:string}|null>(null)
 async function remove() {
  if(!target||busy)return
  setBusy(true);setError('')
  try {
   const current=await loadFile(target.connector,target.note),project=await resolveProject(target.connector)
   const result=await LocalNotebook.deleteNote({projectId:project.id,path:target.note.path!,expectedContent:current.original})
   if(!result.deleted||!result.receipt)throw new Error('未确认删除结果，请刷新核对。')
   try{archiveDeletedSessions(localStorage,connectorBase(target.connector),target.note.id,result.receipt)}catch{/* Keep the original records if annotation backup storage is full. */}
   setDeleted({path:target.note.path!,receipt:result.receipt,projectId:project.id,connectorId:target.connector.id})
   if(target.note.id===selectedId)navigate('/')
   onClose();onRefresh()
  }catch(e){setError(e instanceof Error?e.message:'删除失败，文件保留。')}finally{setBusy(false)}
 }
 async function undo() {
  if(!deleted||busy)return
  setBusy(true);setError('')
  try {const result=await LocalNotebook.restoreDeleted({projectId:deleted.projectId,receipt:deleted.receipt});if(!result.restored)throw new Error('恢复未完成');try{restoreDeletedSessions(localStorage,deleted.receipt)}catch{/* The saved annotation backup remains available. */}setDeleted(null);onRefresh();navigate(`/note/${encodeURIComponent(`${deleted.connectorId}:${result.path}`)}`)}catch(e){setError(e instanceof Error?e.message:'恢复失败，备份保留。')}finally{setBusy(false)}
 }
 return <>{deleted&&<div className="directory-deleted" role="status"><span>已删除 {deleted.path}</span><button className="paper-button" disabled={busy} onClick={()=>void undo()}>撤销删除</button>{!target&&error&&<p role="alert">{error}</p>}</div>}<AlertDialog.Root open={!!target} onOpenChange={open=>{if(!open&&!busy){setError('');onClose()}}}><AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay"/><AlertDialog.Content className="editor-dialog" onEscapeKeyDown={e=>{if(busy)e.preventDefault()}}><AlertDialog.Title>删除“{target?.note.path?.split('/').pop()}”？</AlertDialog.Title><AlertDialog.Description>文件将从本地目录移除，可在本次操作后撤销删除。已有对话和批注记录保留。</AlertDialog.Description>{target&&error&&<p role="alert" className="interaction-error">{error}</p>}<div className="form-actions"><AlertDialog.Cancel className="paper-button" disabled={busy}>取消</AlertDialog.Cancel><button className="paper-button primary" disabled={busy} onClick={()=>void remove()}>{busy?'正在删除…':'删除文件'}</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root></>
}
