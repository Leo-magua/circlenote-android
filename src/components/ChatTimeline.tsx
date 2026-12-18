import { useLayoutEffect, useRef, useState } from 'react'
import type { ChatProviderId, ConversationMessage } from '../lib/chatSessions'
import ChatMessage from './ChatMessage'
export default function ChatTimeline({messages,provider,busy,onRetry,onSaveHtml,saveForNoteId}: {messages:ConversationMessage[];provider:ChatProviderId;busy:boolean;onRetry:()=>void;saveForNoteId?:string;onSaveHtml?:(content:string,message:ConversationMessage)=>void}) {
  const [start,setStart]=useState(()=>Math.max(0,messages.length-40)),[away,setAway]=useState(false)
  const list=useRef<HTMLDivElement>(null),pinned=useRef(true),restore=useRef<{height:number;top:number}|null>(null)
  const latestQuestion=messages.filter(m=>m.role==='user').at(-1)?.id
  const previousQuestion=useRef(latestQuestion)
  useLayoutEffect(()=>{
    const el=list.current;if(!el)return
    if(restore.current) {el.scrollTop=restore.current.top+el.scrollHeight-restore.current.height;restore.current=null}
    else if(pinned.current||latestQuestion!==previousQuestion.current) {pinned.current=true;el.scrollTop=el.scrollHeight}
    previousQuestion.current=latestQuestion
  },[messages,start,latestQuestion])
  function earlier() {const el=list.current;if(el)restore.current={height:el.scrollHeight,top:el.scrollTop};pinned.current=false;setStart(value=>Math.max(0,value-30))}
  function latest() {pinned.current=true;setAway(false);if(list.current)list.current.scrollTop=list.current.scrollHeight}
  return <div className="chat-timeline">
    <div ref={list} className="real-chat-messages" role="log" aria-label="对话消息" aria-live="off" onScroll={e=>{const el=e.currentTarget;const follows=el.scrollHeight-el.scrollTop-el.clientHeight<50;pinned.current=follows;setAway(!follows)}}>
      {start>0&&<button type="button" className="chat-load-earlier" onClick={earlier}>加载更早的 {Math.min(start,30)} 条消息</button>}
      {!messages.length&&<p className="chat-empty">围绕当前笔记提问。切换笔记后，可以在同一会话继续。</p>}
      {messages.slice(start).map(message=><ChatMessage key={message.id} message={message} provider={provider} onSaveHtml={message.state==='completed'&&message.note?.id===saveForNoteId&&onSaveHtml?content=>onSaveHtml(content,message):undefined} retry={!busy&&message.id===messages.at(-1)?.id&&!!message.error?onRetry:undefined}/>)}
    </div>
    {away&&<button type="button" className="chat-jump-latest" onClick={latest}>回到最新</button>}
  </div>
}
