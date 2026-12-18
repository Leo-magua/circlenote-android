import { useVoiceInputVisible } from '../lib/voicePreferences'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocalVoice } from '../hooks/useLocalVoice'
import { mergeVoiceDraft, voicePanelBounds } from '../lib/voiceDraft'
import type { VoiceSelection } from '../lib/voiceDraft'
import type { ChatProviderId } from '../lib/chatSessions'
import { cleanupVoiceText } from '../services/voiceCleanup'
import VoiceButton from './VoiceButton'
import VoicePreview from './VoicePreview'
import type { VoiceDestination } from './VoicePreview'
import './voiceInput.css'

interface Props {
  active?:boolean;disabled?:boolean;editorMode?:boolean;chatMode?:boolean;canAnnotate?:boolean;provider?:ChatProviderId
  onPrepare?:()=>void
  onInsert:(target:VoiceDestination,text:string)=>boolean|Promise<boolean>
}

export default function VoiceInput(props: Props) {
  const visible = useVoiceInputVisible()
  return visible ? <EnabledVoiceInput {...props}/> : null
}

function EnabledVoiceInput({active=true,disabled=false,editorMode=false,chatMode=false,canAnnotate=false,provider='hermes',onPrepare,onInsert}:Props) {
  const anchor=useRef<HTMLSpanElement>(null),output=useRef<HTMLTextAreaElement>(null)
  const [draft,setDraft]=useState<string|null>(null),draftRef=useRef<string|null>(null)
  const bindOutput=useCallback((node:HTMLTextAreaElement|null)=>{output.current=node},[])
  const [base,setBase]=useState<VoiceSelection>({source:'',start:0,end:0})
  const [opened,setOpened]=useState(false),[engaged,setEngaged]=useState(false)
  const [tidying,setTidying]=useState(false),[sending,setSending]=useState(false),[error,setError]=useState(''),[undo,setUndo]=useState<string|null>(null)
  const [selection,setSelection]=useState<number|null>(null)
  const range=useRef({start:0,end:0}),capture=useRef<VoiceSelection>({source:'',start:0,end:0})
  const tidyAfter=useRef(false),chatAfter=useRef(false),cleanup=useRef<AbortController|null>(null),epoch=useRef(0)
  const [bounds,setBounds]=useState<{left:number;top:number;bottom:number;width:number}|null>(null)
  function keep(text:string|null,cursor?:number){
    draftRef.current=text;setDraft(text)
    if(cursor!==undefined){range.current={start:cursor,end:cursor};setSelection(cursor)}
  }
  async function tidy(text:string){
    const token=++epoch.current,controller=new AbortController();cleanup.current=controller
    setTidying(true)
    const timer=setTimeout(()=>controller.abort(new DOMException('整理超时','TimeoutError')),60000)
    try {
      const next=await cleanupVoiceText(text,provider,controller.signal)
      if(token===epoch.current){setUndo(text);keep(next,next.length)}
    }catch(reason){
      if(token===epoch.current)setError(reason instanceof Error?`${reason.message} 原始文字已保留。`:'整理失败，原始文字已保留。')
    }finally{clearTimeout(timer);if(token===epoch.current){cleanup.current=null;setTidying(false)}}
  }
  const voice=useLocalVoice(text=>{
    const next=mergeVoiceDraft(capture.current,text)
    keep(next.text,next.cursor)
    if(!editorMode&&(chatAfter.current||tidyAfter.current))void deliver('chat',next.text)
    else if(tidyAfter.current)void tidy(next.text)
    tidyAfter.current=false;chatAfter.current=false
  })
  const recording=engaged||voice.starting||voice.listening
  const busy=recording||voice.busy||tidying||sending
  const visible=opened||draft!==null||voice.previewVisible
  const preview=voice.previewVisible?mergeVoiceDraft(base,voice.preview).text:draft??''
  function prepare(){
    const el=output.current,source=draftRef.current??''
    const start=el?.selectionStart??range.current.start,end=el?.selectionEnd??range.current.end
    capture.current={source,start,end};setBase({source,start,end});onPrepare?.()
  }
  function begin(){
    tidyAfter.current=false;chatAfter.current=chatMode&&!editorMode;setUndo(null);setError('');setOpened(true);setEngaged(true)
    // Blur only after capturing the caret; the panel moves above a visible keyboard.
    output.current?.blur()
    void voice.start().finally(()=>setEngaged(false))
  }
  function cancelSegment(){
    tidyAfter.current=false;chatAfter.current=false;setEngaged(false);voice.cancel()
    keep(capture.current.source||null,capture.current.start)
    setOpened(!!capture.current.source)
  }
  function abortCleanup(){epoch.current++;cleanup.current?.abort();cleanup.current=null}
  function discard(){
    abortCleanup()
    voice.cancel();tidyAfter.current=false;chatAfter.current=false;setEngaged(false);setTidying(false)
    keep(null,0);setOpened(false);setError('');setUndo(null)
  }
  function suspend(){
    abortCleanup();tidyAfter.current=false;chatAfter.current=false;setEngaged(false);setTidying(false);voice.cancel()
    // Keep committed/typed text when switching apps or opening the note editor.
    setOpened(draftRef.current!==null)
  }
  async function deliver(target:VoiceDestination,text:string){
    const token=epoch.current
    setSending(true);setError('')
    try{if(await onInsert(target,text)&&token===epoch.current){output.current?.blur();discard()}}
    catch(reason){if(token===epoch.current)setError(reason instanceof Error?reason.message:'发送失败，语音文字已保留。')}
    finally{setSending(false)}
  }
  function insert(target:VoiceDestination){
    const text=draftRef.current??''
    if(busy||voice.canRetry||!text.trim())return
    void deliver(target,text)
  }
  useEffect(()=>{
    let live=true
    if(!active)queueMicrotask(()=>{if(live)suspend()})
    return()=>{live=false;abortCleanup()}
    // Cancel native work when a reader is hidden or unmounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active])
  useEffect(()=>{
    const hide=()=>{if(document.hidden)suspend()}
    document.addEventListener('visibilitychange',hide)
    return()=>document.removeEventListener('visibilitychange',hide)
    // Only refs and stable setters are used by suspend.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  useLayoutEffect(()=>{
    const host=anchor.current?.parentElement
    if(!host)return
    const view=window.visualViewport
    const measure=()=>{
      const next=voicePanelBounds(host.getBoundingClientRect(),{left:view?.offsetLeft??0,top:view?.offsetTop??0,width:view?.width??innerWidth,height:view?.height??innerHeight})
      setBounds(old=>JSON.stringify(old)===JSON.stringify(next)?old:next)
    }
    const observer=new ResizeObserver(measure);observer.observe(host)
    measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true)
    view?.addEventListener('resize',measure);view?.addEventListener('scroll',measure)
    return()=>{observer.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);view?.removeEventListener('resize',measure);view?.removeEventListener('scroll',measure)}
  },[active])
  const status=sending?'正在发送对话…':tidying?'正在整理文本…':voice.starting||engaged?'正在准备录音…':voice.listening?'正在听，识别文字会持续更新':voice.busy?'正在识别最后一段…':''
  return <><span ref={anchor} hidden/>{active&&bounds&&createPortal(
    <div className={`voice-input ${visible?'voice-input-open':''} ${recording?'voice-input-recording':''}`} aria-label={editorMode?'编辑器语音输入':'语音输入'} style={{left:bounds.left,width:bounds.width,bottom:Math.max(0,innerHeight-bounds.bottom),maxHeight:Math.max(0,bounds.bottom-bounds.top)}}>
      {visible&&<VoicePreview text={preview} parts={voice.parts} active={busy} status={status} canAnnotate={canAnnotate} editorMode={editorMode} onOutput={bindOutput} selection={selection}
        onCancel={discard} onChange={text=>{if(voice.previewVisible)voice.cancel();tidyAfter.current=false;chatAfter.current=false;setUndo(null);keep(text);setSelection(null)}}
        onSelection={(start,end)=>{if(!busy)range.current={start,end}}}
        onInsert={insert} onRetry={voice.retry} onUndo={undo!==null?()=>{keep(undo,undo.length);setUndo(null)}:undefined}/>}
      {(error||voice.error)&&<div className="voice-input-error" role="alert">{error||voice.error}{voice.canRetry&&<button type="button" onClick={voice.retry}>重试识别</button>}</div>}
      <div className="voice-input-controls">
        <VoiceButton listening={recording} upSendsChat={!editorMode} chatMode={chatMode&&!editorMode} disabled={disabled||voice.busy||voice.canRetry||tidying||sending} hasDraft={visible&&!busy} onPrepare={prepare} onStart={begin} onStop={()=>{setEngaged(false);voice.stop()}} onCancel={cancelSegment} onDir={dir=>{tidyAfter.current=dir==='up'}} onConfirm={()=>insert(editorMode?'body':chatMode?'chat':canAnnotate?'latest':'new')}/>
      </div>
    </div>,document.body)}</>
}
