import { useCallback, useLayoutEffect, useRef } from 'react'
import { MessageCircle, MessageCirclePlus, MessageSquareText, Undo2, FilePenLine, X } from 'lucide-react'
import type { VoicePart } from '../lib/voiceSegments'

export type VoiceDestination='latest'|'new'|'chat'|'body'
interface Props {
  text:string;parts:VoicePart[];active:boolean;status:string;canAnnotate:boolean;editorMode:boolean
  onOutput:(node:HTMLTextAreaElement|null)=>void;selection:number|null
  onCancel:()=>void;onChange:(text:string)=>void;onSelection:(start:number,end:number)=>void
  onInsert:(target:VoiceDestination)=>void;onRetry:()=>void;onUndo?:()=>void
}
export default function VoicePreview({text,parts,active,status,canAnnotate,editorMode,onOutput,selection,onCancel,onChange,onSelection,onInsert,onRetry,onUndo}:Props) {
  const output=useRef<HTMLTextAreaElement>(null)
  const bindOutput=useCallback((node:HTMLTextAreaElement|null)=>{output.current=node;onOutput(node)},[onOutput])
  const failed=parts.some(part=>part.state==='failed')
  useLayoutEffect(()=>{
    const el=output.current;if(!el)return
    el.style.height='0px';el.style.height=Math.min(240,Math.max(44,el.scrollHeight))+'px'
    if(active)el.scrollTop=el.scrollHeight
    else if(selection!==null)el.setSelectionRange(selection,selection)
  },[text,active,selection,output])
  const actions=editorMode?[{id:'body' as const,label:'插入正文',Icon:FilePenLine}]:[
    {id:'latest' as const,label:'插入最新批注',Icon:MessageSquareText},
    {id:'new' as const,label:'创建新批注',Icon:MessageCirclePlus},
    {id:'chat' as const,label:'发送到 AI 对话',Icon:MessageCircle},
  ]
  return <section className="voice-preview" aria-label="语音文字气泡" aria-busy={active}>
    <div className="voice-preview-tools">
      <button type="button" title="取消语音草稿" aria-label="取消语音草稿" onClick={onCancel}><X size={17}/></button>
      {onUndo&&!active&&<button type="button" title="撤销整理" aria-label="撤销整理" onClick={onUndo}><Undo2 size={16}/></button>}
    </div>
    {status&&<div className="voice-preview-status" role="status">{status}</div>}
    <textarea ref={bindOutput} className="voice-preview-text" aria-label="语音识别内容" value={text} readOnly={active} tabIndex={active?-1:0} placeholder={active?'正在听…':'点击输入或继续说话'} title="点击文字编辑；按住下方继续说话" onSelect={event=>onSelection(event.currentTarget.selectionStart,event.currentTarget.selectionEnd)} onChange={event=>onChange(event.target.value)}/>
    {failed&&!active&&<p role="alert">有片段未识别，已识别内容保留。<button type="button" onClick={onRetry}>重试识别</button></p>}
    {!active&&<div className="voice-preview-actions" role="toolbar" aria-label="语音文字去向">{actions.map(({id,label,Icon})=><button type="button" key={id} disabled={!text.trim()||failed||id==='latest'&&!canAnnotate} title={id==='latest'&&!canAnnotate?'尚无批注，请创建新批注':label} aria-label={label} onClick={()=>onInsert(id)}><Icon size={20}/></button>)}</div>}
  </section>
}
