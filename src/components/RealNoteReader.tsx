import ProjectSelection from './ProjectSelection'
import { projectView, type ProjectView } from '../lib/projectProjection'
import { useMemo } from 'react'
import { exportNoteText } from '../lib/noteExport'
import { buildNotePdfHtml, exportNotePdf } from '../lib/pdfExport'
import {useNotebookLinks} from '../context/notebookLinks'
import {readSelectionMode} from '../lib/selectionPreferences'
import {appendVoiceText} from '../lib/voiceSegments'
import { findQuoteRange } from '../lib/annotationPin'
import { useAnnotationSync } from '../hooks/useAnnotationSync'
import { useNoteCanvas } from '../hooks/useNoteCanvas'
import { screenPointToNote } from '../lib/noteCanvas'
import type { ArtifactDraft } from './ArtifactComposer'
import type { ConversationMessage, ArtifactTask } from '../lib/chatSessions'
import VoiceInput from './VoiceInput'
import type { VoiceDestination } from './VoicePreview'
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useChat } from '../context/chatContext'
import { conversationId, prepareNoteContext } from '../lib/chatSessions'
import OriginalNote from './OriginalNote'
import RealAnnotations from './RealAnnotations'
import { bindNoteCircle } from '../lib/noteCircle'
import { paintLiveNoteCircle } from '../lib/liveNoteCircle'
import type { Point } from '../types'
import { annotationAnchor } from '../lib/noteAnnotations'
import type { NoteAnnotation, NoteCircleSelection } from '../lib/noteAnnotations'
import type { NoteSource } from '../lib/noteResources'
import type { GitHubAnnotationTarget } from '../services/annotations'
import type { ResultActions } from '../ResultDemo'

const NoteChatPanel=lazy(()=>import('./NoteChatPanel'))
type Message = { role:'user'|'assistant'; content:string; quote?:string }
type Session = { provider:'hermes'|'codex'; conversations:Record<string,Message[]>; annotations:NoteAnnotation[] }
function readSession(key:string):Session {
  const empty:Session={provider:'hermes',conversations:{},annotations:[]}
  try {
    let value=JSON.parse(localStorage.getItem(key)||'null')
    try{const journal=JSON.parse(localStorage.getItem(key+':annotation-journal.v1')||'null');if(Array.isArray(journal?.desired))value={...(value??empty),annotations:journal.desired}}catch{/* A damaged sync journal must not hide the original local session. */}
    if(!value||!['hermes','codex'].includes(value.provider)||!value.conversations||!Array.isArray(value.annotations))return empty
    for(const messages of Object.values(value.conversations))if(!Array.isArray(messages)||messages.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||(m.quote!==undefined&&typeof m.quote!=='string')))return empty
    if(value.annotations.some((a:NoteAnnotation)=>!a||typeof a.id!=='string'||typeof a.quote!=='string'||typeof a.text!=='string'))return empty
    return {...value,annotations:value.annotations.map((a:NoteAnnotation)=>({...a,size:a.size&&Number.isFinite(a.size.width)&&Number.isFinite(a.size.height)&&a.size.width>=1&&a.size.height>=1?{width:Math.max(180,Math.min(2000,a.size.width)),height:Math.max(100,Math.min(2000,a.size.height))}:undefined,cardOffset:a.cardOffset&&Number.isFinite(a.cardOffset.x)&&Number.isFinite(a.cardOffset.y)?a.cardOffset:undefined,anchor:a.anchor&&Number.isFinite(a.anchor.x)&&Number.isFinite(a.anchor.y)?a.anchor:undefined,mark:Array.isArray(a.mark)&&a.mark.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y))?a.mark:undefined}))}
  }catch{return empty}
}
export default function RealNoteReader({project,onProjectEdit,githubAnnotations,id,title,content,format,source,actionsRef,artifactParentId=null,artifactNoteId,onSaveArtifact,artifactTask,onCancelArtifact,annotationsVisible=true,onRevealAnnotations,active=true}:{project?:ProjectView;onProjectEdit?:(html:string)=>void;githubAnnotations?:GitHubAnnotationTarget;active?:boolean;annotationsVisible?:boolean;onRevealAnnotations?:()=>void;id:string;title:string;content:string;format?:string;source?:NoteSource;actionsRef:RefObject<ResultActions|null>;artifactParentId?:string|null;artifactNoteId?:string;onSaveArtifact?:(draft:ArtifactDraft)=>void;artifactTask?:ArtifactTask;onCancelArtifact?:()=>void}) {
  const [editQuote,setEditQuote]=useState<NoteAnnotation|null>(null)
  const fingerprint=useMemo(()=>{
    if (!project) return undefined
    let hash=2166136261
    for(let i=0;i<content.length;i++)hash=Math.imul(hash^content.charCodeAt(i),16777619)
    return content.length+'-'+hash
  },[project,content])
  const notebookLinks=useNotebookLinks()
  const key=`circlenote.interaction.v1:${source?.base??window.location.origin}:${id}`
  const [sessionState,setSessionState]=useState(()=>({key,session:readSession(key)}))
  const session=sessionState.key===key?sessionState.session:readSession(key)
  const setSession=(updater:(value:Session)=>Session)=>{setSessionState(prev=>{const base=prev.key===key?prev.session:readSession(key);return {key,session:updater(base)}})}
  const annotationSync=useAnnotationSync(key,source,artifactParentId,session.annotations,next=>setSession(value=>({...value,annotations:next})),githubAnnotations)
  const chat=useChat(),room=chat.active,{open,setOpen}=chat
  const [exporting,setExporting]=useState(false)
  const exportBusy=useRef(false)
  const [records,setRecords]=useState(false),[armed,setArmed]=useState(false)
  const [chatQuote,setChatQuote]=useState(''),[error,setError]=useState(''),[contextLimited,setContextLimited]=useState(false)
  const [selected,setSelected]=useState<string|null>(null),[cursor,setCursor]=useState<{id:string;pos:number}|null>(null)
  const liveCircle=useRef<SVGSVGElement>(null)
  const {host,camera:cameraRef,display:canvasDisplay,reset:resetCanvas}=useNoteCanvas(active)
  const lastAnnotation=useRef<string|null>(null)
  useEffect(()=>{if(sessionState.key!==key)return;try{localStorage.setItem(key,JSON.stringify(sessionState.session))}catch{queueMicrotask(()=>setError('浏览器无法保存批注，当前变更尚未保存。'))}},[key,sessionState])
  useEffect(()=>{
    const container=host.current
    if(!container||!active)return
    let dispose=()=>{},bound:HTMLElement|null=null,frame:HTMLIFrameElement|null=null
    const selectedCircle=({quote,points,hits}:NoteCircleSelection)=>{
      setArmed(false);onRevealAnnotations?.()
      if(document.activeElement instanceof HTMLTextAreaElement)document.activeElement.blur()
      if(!quote){setError('没有圈到正文，请围住一段文字再试。');return}
      const parent=container.parentElement!,rect=parent.getBoundingClientRect(),frameRect=frame?.getBoundingClientRect()
      const scroll={x:frame?.contentWindow?.scrollX??container.scrollLeft,y:frame?.contentWindow?.scrollY??container.scrollTop}
      const camera=cameraRef.current
      const mark=points.map(point=>screenPointToNote(frameRect?{x:frameRect.left-rect.left+point.x*camera.scale,y:frameRect.top-rect.top+point.y*camera.scale}:{x:point.x-rect.left,y:point.y-rect.top},camera,scroll))
      const annotation:NoteAnnotation={id:conversationId(),quote,...(project?{hits,fingerprint}:{}),text:'',created:new Date().toISOString(),mark,anchor:annotationAnchor(mark,{width:parent.clientWidth,height:parent.clientHeight},scroll),collapsed:false}
      setSession(value=>({...value,annotations:[...value.annotations,annotation]}));lastAnnotation.current=annotation.id;setSelected(annotation.id);setCursor(null);setRecords(false);setOpen(false);setError('')
    }
    const renderStroke=(points:Point[]|null)=>{
      const surface=liveCircle.current
      if(!surface)return
      const parent=container.parentElement!.getBoundingClientRect(),rect=frame?.getBoundingClientRect()
      const scale=cameraRef.current.scale
      paintLiveNoteCircle(surface,points?.map(point=>rect?{x:point.x*scale+rect.left-parent.left,y:point.y*scale+rect.top-parent.top}:{x:point.x-parent.left,y:point.y-parent.top})??null)
    }
    const attach=()=>{
      const nextFrame=container.querySelector('iframe')
      if(frame!==nextFrame){frame?.removeEventListener('load',reload);frame=nextFrame;frame?.addEventListener('load',reload)}
      const root=frame?frame.contentDocument?.body:container.querySelector<HTMLElement>('article')
      if(!root||root===bound)return
      dispose();bound=root;dispose=bindNoteCircle(root,armed,selectedCircle,window,renderStroke,readSelectionMode(localStorage))
    }
    function reload(){bound=null;attach()}
    const observer=new MutationObserver(attach);observer.observe(container,{childList:true,subtree:true});attach()
    return()=>{observer.disconnect();frame?.removeEventListener('load',reload);dispose()}
  },[armed,content,format,project,fingerprint,setOpen,onRevealAnnotations,active,cameraRef,host])
  function renderedText(){
    const container=host.current,frame=container?.querySelector('iframe')
    const presented=frame?.contentDocument?.body?.innerText??container?.querySelector<HTMLElement>('article')?.innerText
    if(presented?.trim())return presented
    if(format==='.html'){const doc=new DOMParser().parseFromString(content,'text/html');doc.querySelectorAll('script,style').forEach(node=>node.remove());return doc.body.textContent??''}
    return content
  }
  async function send(retry=false, voiceText?:string, quoteOverride?:string){
    const submittedText=(voiceText??room.draft).trim()
    let linkedNotes:import('../lib/chatSessions').NoteContext[]=[]
    try {linkedNotes=await Promise.all((room.attachments??[]).filter(n=>n.id!==notebookLinks?.currentId).map(n=>{if(!notebookLinks)throw new Error('关联笔记来源不可用');return notebookLinks.resolve(n.id)}))}catch(reason){setError(reason instanceof Error?reason.message:'关联笔记加载失败，请移除后重试。');return}
    const text=artifactTask?content:renderedText();setContextLimited(text.length>80000);setError('');await chat.send({id:`${source?.base??window.location.origin}:${id}`,title,path:source?.path??title,format:format??'.md',content:text,linkedNotes,annotations:session.annotations,artifactTask:artifactTask&&(artifactTask.mode!=='tool'||content.length<=1000000)?{...artifactTask,requestId:conversationId(),expectedContent:content,format:format??'.md',annotationSession:localStorage.getItem(key)??undefined,annotations:prepareNoteContext({id,title,path:source?.path??title,format:format??'.md',content,annotations:session.annotations}).annotations}:undefined},quoteOverride??chatQuote,retry,room.id,submittedText)}
  function reviseByAnnotation(annotationId:string){
    const target=session.annotations.find(a=>a.id===annotationId)
    if(!target)return
    setOpen(true);setRecords(false)
    if(room.messages.some(message=>message.state==='streaming')){setError('当前对话正在回复，请稍后发送。');return}
    const opinion=target.text.trim()
    if(!opinion){setChatQuote(target.quote);setError('请先填写批注意见，或在下方输入修改要求后发送。');return}
    setChatQuote('')
    const prompt=`请按这条批注意见修改当前文件内容，保留未要求修改的内容和原有结构：\n${opinion}`
    void send(false,prompt,target.quote).catch(reason=>setError(reason instanceof Error?reason.message:'发送失败，请重试。'))
  }
  function changeAnnotation(annotationId:string,text:string,pos:number|null){setSession(value=>({...value,annotations:value.annotations.map(a=>a.id===annotationId?{...a,text}:a)}));if(pos!==null)setCursor({id:annotationId,pos})}
  function focusAnnotation(annotationId:string,pos:number|null){setCursor(previous=>{if(pos===null)return previous?.id===annotationId?null:previous;return previous?.id===annotationId&&previous.pos===pos?previous:{id:annotationId,pos}})}
  function collapse(annotationId:string,collapsed:boolean){setSession(value=>({...value,annotations:value.annotations.map(a=>a.id===annotationId?{...a,collapsed}:a)}));if(collapsed)setCursor(value=>value?.id===annotationId?null:value)}
  function remove(annotationId:string){setSession(value=>({...value,annotations:value.annotations.filter(a=>a.id!==annotationId)}));setCursor(value=>value?.id===annotationId?null:value);if(lastAnnotation.current===annotationId)lastAnnotation.current=null}
  function showAnnotation(a:NoteAnnotation){
    onRevealAnnotations?.()
    resetCanvas()
    const container=host.current,frame=container?.querySelector('iframe')
    const anchor=a.anchor??{x:12,y:(frame?.contentWindow?.scrollY??container?.scrollTop??0)+100}
    setSession(value=>({...value,annotations:value.annotations.map(item=>item.id===a.id?{...item,anchor,collapsed:false}:item)}))
    const root=frame?.contentDocument?.body??container?.querySelector<HTMLElement>('article'),range=root?findQuoteRange(root,a.quote):null,rect=range?.getBoundingClientRect()
    const top=rect?(frame?rect.top+(frame.contentWindow?.scrollY??0):rect.top-(container?.getBoundingClientRect().top??0)+(container?.scrollTop??0)):anchor.y
    if(frame)frame.contentWindow?.scrollTo({top:Math.max(0,top-120),behavior:'smooth'});else container?.scrollTo({top:Math.max(0,top-120),behavior:'smooth'})
    lastAnnotation.current=a.id;setSelected(a.id);setRecords(false);setOpen(false)
  }
  function exportText(text:string,suffix:string){
    void exportNoteText(title,text,suffix).catch(reason=>setError(reason instanceof Error?reason.message:'导出失败'))
  }
  async function exportReading(output:'pdf'|'html'){
    if(exportBusy.current)return
    if(annotationSync.enabled&&annotationSync.status.state==='loading'){setError('批注正在读取，请稍后导出。');return}
    const container=host.current,frame=container?.querySelector('iframe')
    const root=frame?.contentDocument?.body??container?.querySelector<HTMLElement>('article')
    if(!root){setError('正文尚未加载完成，请稍后重试。');return}
    exportBusy.current=true;setExporting(true);setError('')
    try{
      if(output==='html')await exportNoteText(title+'-批注',await buildNotePdfHtml({title,root,annotations:session.annotations,output}),'.html')
      else await exportNotePdf({title,root,annotations:session.annotations})
    }
    catch(reason){setError(reason instanceof Error?reason.message:'导出失败，请重试。')}
    finally{exportBusy.current=false;setExporting(false)}
  }
  useImperativeHandle(actionsRef,()=>({openChat:()=>setOpen(true),toggleRecords:()=>setRecords(v=>!v),exportMarkdown:()=>exportText(content,format??'.md'),exportHtml:()=>{void exportReading('html')},exportPdf:()=>{void exportReading('pdf')},showSampleResult:()=>{},startCircle:()=>{setOpen(false);setRecords(false);setArmed(true)}}))
  function insertVoice(target:VoiceDestination,text:string){
    if(target==='chat'){
      setOpen(true);setRecords(false)
      if(room.messages.some(message=>message.state==='streaming')){setError('当前对话正在回复，请稍后发送。语音文字已保留。');return false}
      const submittedText=appendVoiceText(room.draft,text)
      chat.draft(submittedText)
      void send(false,submittedText).catch(reason=>setError(reason instanceof Error?reason.message:'发送失败，文字已保留在对话输入框。'))
      // The AI controller retains an unsent draft or a failed message for retry.
      return true
    }
    const latest=session.annotations.at(-1)
    if(target==='latest'){
      if(!latest){setError('尚无批注，请创建新批注。');return false}
      onRevealAnnotations?.();setSelected(latest.id);setCursor(null);setError('')
      setSession(value=>({...value,annotations:value.annotations.map(a=>a.id===latest.id?{...a,text:appendVoiceText(a.text,text),collapsed:false}:a)}))
      return true
    }
    if(target!=='new')return false
    const context=session.annotations.find(a=>a.id===selected)
    const container=host.current,frame=container?.querySelector('iframe')
    const scroll={x:frame?.contentWindow?.scrollX??container?.scrollLeft??0,y:frame?.contentWindow?.scrollY??container?.scrollTop??0}
    const annotation:NoteAnnotation={id:conversationId(),quote:context?.quote??'',text,created:new Date().toISOString(),collapsed:false,
      ...(context?.mark?{mark:context.mark.map(point=>({...point}))}:{}),
      anchor:context?.anchor?{x:context.anchor.x+12,y:context.anchor.y+24}:{x:scroll.x+16,y:scroll.y+80}}
    setSession(value=>({...value,annotations:[...value.annotations,annotation]}));lastAnnotation.current=annotation.id
    setSelected(annotation.id);setCursor(null);setRecords(false);setOpen(false);onRevealAnnotations?.();setError('')
    return true
  }

  const editSelection=(a:NoteAnnotation)=>{
    if(!a.hits?.length || a.fingerprint!==fingerprint){window.alert('正文已变化，请重新圈选要修改的位置。');return}
    setEditQuote(a)
  }
  const suggestion=onProjectEdit ? [...room.messages].reverse().find(m=>m.state==='completed' && m.artifactTask?.noteId===id && m.artifactTask.revisionContent && !m.artifactTask.error) : undefined
  return <div className={`real-reader ${open?'chat-visible':''}`}>
    {exporting&&<div className="editor-status" role="status">正在准备导出内容和图片…</div>}
    <div className="real-note-viewport" aria-label="笔记画布">
      <div ref={host} className={`real-note-scroll ${format==='.html'?'real-note-html':''}`}><OriginalNote project={!!project} content={project?.preview ?? content} format={format} source={source}/></div>
    </div>
    {(canvasDisplay.scale!==1||canvasDisplay.x!==0||canvasDisplay.y!==0)&&<button type="button" className="note-canvas-reset" onClick={resetCanvas} aria-label={`当前缩放 ${Math.round(canvasDisplay.scale*100)}%，重置画布`} title="重置缩放和画布位置">{Math.round(canvasDisplay.scale*100)}% · 复位</button>}
    <svg ref={liveCircle} className="real-live-circle" aria-hidden="true"><circle r="10" fill="none" stroke="var(--accent)" strokeWidth="2"/><polyline fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>
    {editQuote && onProjectEdit && <ProjectSelection html={content} annotation={editQuote} close={()=>setEditQuote(null)}
      apply={(next,quote)=>{
        if(editQuote.fingerprint!==fingerprint)throw new Error('正文已变化，请重新圈选。')
        const frame=host.current?.querySelector('iframe')
        const top=frame?.contentWindow?.scrollY??0
        frame?.addEventListener('load',()=>frame.contentWindow?.scrollTo(0,top),{once:true})
        onProjectEdit(next)
        setSession(previous=>({...previous,annotations:previous.annotations.flatMap(a=>a.id!==editQuote.id?[a]:a.text.trim()?[{...a,quote:quote||a.quote,collapsed:true,hits:undefined}]:[])}))
        setEditQuote(null)
      }}/>}
    {annotationsVisible&&<RealAnnotations onEditQuote={project && onProjectEdit ? editSelection : undefined} onRevise={source?.readOnly ? undefined : reviseByAnnotation} annotations={session.annotations} host={host} camera={cameraRef} selected={selected} cursor={cursor} onChange={changeAnnotation} onFocus={focusAnnotation} onTap={annotationId=>{lastAnnotation.current=annotationId;setSelected(annotationId)}} onRemove={remove} onCollapse={collapse} onResize={(annotationId,size,anchor,cardOffset)=>setSession(value=>({...value,annotations:value.annotations.map(a=>a.id===annotationId?{...a,size,anchor,cardOffset}:a)}))}/> }
    {annotationSync.enabled&&annotationSync.status.state==='error'&&<div className="annotation-sync-error" role="alert"><span>批注暂未同步：{annotationSync.status.message} 本机记录保留。</span><button className="paper-button" onClick={()=>void annotationSync.retry()?.catch(()=>{})}>重试</button><button className="paper-button" onClick={()=>exportText(JSON.stringify(session.annotations,null,2),'.annotations.json')}>导出本机批注</button><button className="paper-button" onClick={()=>{if(window.confirm('使用服务端批注替换当前显示？本机副本会保留备份，建议先导出。'))void annotationSync.useServer()?.catch(reason=>setError(reason instanceof Error?reason.message:'读取失败'))}}>使用服务端</button></div>}
    {armed&&<div className="circle-mode-hint" role="status">拖动框选，或长按正文画圈<button onClick={()=>setArmed(false)}>取消</button></div>}
    {open&&<Suspense fallback={null}><NoteChatPanel note={{id:`${source?.base??window.location.origin}:${id}`,title,path:source?.path??title,format:format??'.md'}} quote={chatQuote} onSend={send} onSaveHtml={onSaveArtifact?(content:string,message:ConversationMessage)=>onSaveArtifact({noteId:artifactNoteId??id,content,parentId:artifactParentId,source,provenance:{kind:'ai',conversationId:room.id,messageId:message.id,provider:message.provider??room.provider,annotations:session.annotations}}):undefined} notice={error}>
      {suggestion?.artifactTask?.expectedContent===content && onProjectEdit &&
        <button className="paper-button primary" onClick={()=>{
          const proposed=suggestion.artifactTask!.revisionContent!
          if(project?.markdown&&!projectView(proposed).markdown){setError('修订破坏了项目数据格式，未改动正文。');return}
          onProjectEdit(proposed);setOpen(false)
        }}>将 AI 修订应用到草稿</button>}
      {artifactTask&&artifactTask.mode!=='tool'&&<div className="chat-explicit-quote"><span>生成并保存新版本</span><button type="button" onClick={onCancelArtifact} aria-label="取消产物生成">取消</button></div>}
      {chatQuote&&<div className="chat-explicit-quote"><span title={chatQuote}>引用：{chatQuote}</span><button type="button" onClick={()=>setChatQuote('')} aria-label="清除对话引用">×</button></div>}
      {contextLimited&&<p className="source-path">本次对话提供笔记前 8 万字符。</p>}
    </NoteChatPanel></Suspense>}
    {records&&<aside className="real-records" aria-label="批注记录"><header><strong>批注</strong><button className="icon-button" onClick={()=>setRecords(false)} aria-label="关闭批注">×</button></header>{!session.annotations.length&&<p>{annotationSync.enabled&&annotationSync.status.state==='loading'?'正在读取批注…':'圈选正文后添加批注。'}</p>}{session.annotations.map(a=><div key={a.id}><blockquote>{a.quote}</blockquote><p>{a.text||'空白批注'}</p><button onClick={()=>showAnnotation(a)}>查看批注</button>{project && onProjectEdit && a.hits?.length && <button onClick={()=>editSelection(a)}>改原文</button>}<button onClick={()=>{setChatQuote(a.quote);setOpen(true);setRecords(false)}}>带入对话</button><button onClick={()=>remove(a.id)}>移除批注</button></div>)}</aside>}
    <VoiceInput key={room.id} active={active} chatMode={open} provider={room.provider} canAnnotate={session.annotations.length>0} onInsert={insertVoice}/>

  </div>
}
