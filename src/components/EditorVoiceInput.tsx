import { useRef } from 'react'
import type { RefObject } from 'react'
import { insertEditorVoice } from '../lib/editorVoice'
import { useChat } from '../context/chatContext'
import VoiceInput from './VoiceInput'

export default function EditorVoiceInput({editorRef,disabled,onChange}:{editorRef:RefObject<HTMLTextAreaElement|null>;disabled:boolean;onChange:(value:string)=>void}){
  const chat=useChat()
  const capture=useRef<{source:string;start:number;end:number}|null>(null)
  return <VoiceInput editorMode disabled={disabled} provider={chat.active.provider} onPrepare={()=>{
    const el=editorRef.current
    // Holding to continue inside the bubble must retain the original body selection.
    if(el&&(!capture.current||document.activeElement===el))capture.current={source:el.value,start:el.selectionStart,end:el.selectionEnd}
  }} onInsert={(_,text)=>{
    const el=editorRef.current;if(!el||disabled||!text.trim())return false
    const range=capture.current,unchanged=range?.source===el.value
    const next=insertEditorVoice(el.value,text,unchanged?range.start:el.selectionStart,unchanged?range.end:el.selectionEnd)
    onChange(next.content)
    requestAnimationFrame(()=>{if(editorRef.current===el)el.setSelectionRange(next.cursor,next.cursor)})
    capture.current={source:next.content,start:next.cursor,end:next.cursor}
    return true
  }}/>
}
