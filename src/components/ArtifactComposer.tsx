import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import OriginalNote from './OriginalNote'
import type { NoteSource } from '../lib/noteResources'
import { conversationId } from '../lib/chatSessions'
export interface ArtifactDraft {noteId:string;content:string;format?:string;parentId:string|null;provenance:Record<string,unknown>;source?:NoteSource}
export default function ArtifactComposer({draft,source,onClose,onSave,onGenerate}: {draft:ArtifactDraft;source?:NoteSource;onClose:()=>void;onSave:(content:string,title:string,requestId:string)=>Promise<void>;onGenerate?:()=>void}) {
 const [content,setContent]=useState(draft.content),[title,setTitle]=useState(''),[preview,setPreview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [requestId,setRequestId]=useState(conversationId)
 async function save(){setBusy(true);setError('');try{await onSave(content,title,requestId)}catch(e){setError(e instanceof Error?e.message:'保存失败，内容已保留。')}finally{setBusy(false)}}
 return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)onClose()}}><Dialog.Portal><Dialog.Overlay className="editor-dialog-overlay"/><Dialog.Content className="artifact-composer" onEscapeKeyDown={e=>{if(busy)e.preventDefault()}} onInteractOutside={e=>e.preventDefault()}>
  <header><div><Dialog.Title>修改内容</Dialog.Title><Dialog.Description>保存时保留历史副本，成功后自动显示修改后的内容。</Dialog.Description></div><button className="icon-button" aria-label="关闭产物编辑" disabled={busy} onClick={onClose}><X size={18}/></button></header>
  <input aria-label="产物版本名称" placeholder="版本名称（可选）" maxLength={120} value={title} disabled={busy} onChange={e=>{setTitle(e.target.value);setRequestId(conversationId())}}/>
  <div className="artifact-editor-tabs"><button className={`paper-button ${!preview?'primary':''}`} onClick={()=>setPreview(false)}>{draft.format&&draft.format!=='.html'?'原文内容':'HTML 内容'}</button><button className={`paper-button ${preview?'primary':''}`} onClick={()=>setPreview(true)}>预览</button>{onGenerate&&<button className="paper-button" disabled={busy} onClick={onGenerate}>让 AI 生成并保存</button>}</div>
  {preview?<div className="artifact-draft-preview"><OriginalNote content={content} format={draft.format??'.html'} source={source}/></div>:<textarea aria-label={draft.format&&draft.format!=='.html'?'笔记原文内容':'产物 HTML 内容'} placeholder="粘贴完整 HTML，或从 AI 回答的 HTML 代码块保存…" value={content} disabled={busy} onChange={e=>{setContent(e.target.value);setRequestId(conversationId())}}/>}
  {error&&<p role="alert" className="interaction-error">{error}</p>}
  <footer><span>只在保存成功后创建版本</span><button className="paper-button" disabled={busy} onClick={onClose}>取消</button><button className="paper-button primary" disabled={busy||!content.trim()} onClick={()=>void save()}>{busy?'正在保存…':'保存并打开新版本'}</button></footer>
 </Dialog.Content></Dialog.Portal></Dialog.Root>
}
