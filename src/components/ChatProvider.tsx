import {readyAiEndpoint,jobEndpoint,createChat,cancelChat,streamChat} from '../services/chatTransport'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChatContext } from '../context/chatContext'
import { CHAT_BOARD_KEY, buildTurnContext, prepareNoteContext, conversationId, loadChatBoard, newConversation, removeConversation } from '../lib/chatSessions'
import type { ChatBoard, ChatProviderId, Conversation, ConversationMessage, NoteContext } from '../lib/chatSessions'
interface Running { controller: AbortController; base:string; jobId?: string; messageId: string; cancelled?:boolean; createdCount?:number }
export default function ChatProvider({children}:{children:ReactNode}) {
  const [board,setBoard]=useState<ChatBoard>(()=>loadChatBoard(localStorage))
  const [open,setOpen]=useState(false),[storageError,setStorageError]=useState('')
  const latest=useRef(board),running=useRef(new Map<string,Running>())
  useLayoutEffect(()=>{latest.current=board},[board])
  const hasStreaming=board.conversations.some(room=>room.messages.some(m=>m.state==='streaming'))
  useEffect(()=>{
    const compact=(value:ChatBoard):ChatBoard=>({...value,conversations:value.conversations.map(room=>({...room,messages:room.messages.map(m=>{
      const t=m.artifactTask
      if(!t)return m
      const next={...t}
      if((next.revisionContent?.length??0)>24000)delete next.revisionContent
      if((next.expectedContent?.length??0)>24000)delete next.expectedContent
      if((next.expectedSource?.length??0)>24000)delete next.expectedSource
      return {...m,artifactTask:next}
    })}))})
    const save=()=>{try {localStorage.setItem(CHAT_BOARD_KEY,JSON.stringify(compact(latest.current)))} catch {queueMicrotask(()=>setStorageError('浏览器存储已满或不可用，当前对话变更尚未保存。'))}}
    if(!hasStreaming){save();return}
    const timer=window.setTimeout(save,500)
    const flush=()=>{window.clearTimeout(timer);save()}
    window.addEventListener('pagehide',flush)
    return ()=>{window.clearTimeout(timer);window.removeEventListener('pagehide',flush)}
  },[board,hasStreaming])
  function update(id:string,edit:(room:Conversation)=>Conversation) {
    setBoard(value=>({...value,conversations:value.conversations.map(room=>room.id===id?edit(room):room)}))
  }
  function updateMessage(roomId:string,messageId:string,values:Partial<ConversationMessage>) {
    update(roomId,room=>({...room,updated:Date.now(),messages:room.messages.map(m=>m.id===messageId?{...m,...values}:m)}))
  }
  async function stream(roomId:string,task:Running) {
    const timer=window.setTimeout(()=>task.controller.abort(new DOMException('AI 回复超时，收到的内容已保留。','TimeoutError')),195000)
    try {
      await streamChat(task.base,task.jobId!,task.controller.signal,data=>{
        if(running.current.get(roomId)!==task)return
        if((data.createdNotes?.length??0)>(task.createdCount??0)){task.createdCount=data.createdNotes!.length;window.dispatchEvent(new Event('circlenote:files-changed'))}
        const state=data.state==='running'?'streaming':data.state
        updateMessage(roomId,task.messageId,{...(data.state==='completed'&&data.revision?{artifactTask:{...latest.current.conversations.find(c=>c.id===roomId)!.messages.find(m=>m.id===task.messageId)!.artifactTask!,revisionContent:data.revision.content,format:data.revision.format}}:{}),content:data.text,state,status:state==='streaming'?data.status:undefined,error:data.error,...(state!=='streaming'?{finishedAt:Date.now()}: {})})
      })
    } catch(reason) {
      if(task.controller.signal.reason?.name==='TimeoutError')void cancelChat(task.base,task.jobId!).catch(()=>{})
      if(running.current.get(roomId)===task) updateMessage(roomId,task.messageId,{state:task.controller.signal.aborted?'cancelled':'error',status:undefined,finishedAt:Date.now(),error:task.controller.signal.aborted?(task.controller.signal.reason?.name==='TimeoutError'?'AI 回复超时，收到的内容已保留。':'已停止，收到的内容已保留。'):reason instanceof Error?reason.message:'回复连接失败。'})
    } finally {clearTimeout(timer);if(running.current.get(roomId)===task)running.current.delete(roomId)}
  }
  useEffect(()=>{
    for(const room of latest.current.conversations) {
      const message=room.messages.find(m=>m.state==='streaming'&&m.jobId)
      if(message?.jobId&&!running.current.has(room.id)) {
        try{
          const task={controller:new AbortController(),base:jobEndpoint(message.jobBase),jobId:message.jobId,messageId:message.id}
          running.current.set(room.id,task);void stream(room.id,task)
        }catch(e){updateMessage(room.id,message.id,{state:'error',error:e instanceof Error?e.message:'无法恢复请求',finishedAt:Date.now()})}
      }
    }
    const tasks=running.current
    return ()=>{for(const task of tasks.values())task.controller.abort();tasks.clear()}
    // Only mounting/reloading resumes pending jobs. Switching notes does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  const active=board.conversations.find(c=>c.id===board.activeId)??board.conversations[0]
  function create(provider:ChatProviderId=active.provider) {
    const room=newConversation(provider)
    setBoard(v=>({...v,activeId:room.id,conversations:[room,...v.conversations]}));setOpen(true)
  }
  function remove(id:string) {
    const room=latest.current.conversations.find(c=>c.id===id)
    if(!room)return
    const task=running.current.get(id)
    running.current.delete(id)
    if(task){task.cancelled=true;task.controller.abort();if(task.jobId)void cancelChat(task.base,task.jobId).catch(()=>{})}
    for(const message of room.messages.filter(m=>m.state==='streaming'&&m.jobId&&m.jobId!==task?.jobId)){
      try{void cancelChat(jobEndpoint(message.jobBase),message.jobId!).catch(()=>{})}catch{/* Unknown legacy endpoint: never send cancellation to a different service. */}
    }
    setBoard(value=>removeConversation(value,id))
  }
  function changeProvider(provider:ChatProviderId) {
    if(provider===active.provider)return
    if(!active.messages.length)update(active.id,room=>({...room,provider}))
    else create(provider)
  }
  async function send(note:NoteContext,quote:string,retry=false,roomId?:string,submittedText?:string) {
    const room=latest.current.conversations.find(c=>c.id===(roomId??latest.current.activeId))
    if(!room)return
    if(running.current.has(room.id))return
    let previousUserIndex=room.messages.length-1
    while(previousUserIndex>=0&&room.messages[previousUserIndex].role!=='user')previousUserIndex--
    const text=retry?room.messages[previousUserIndex]?.content:(submittedText??room.draft.trim())
    if(!text)return
    let endpoint:string
    try{endpoint=await readyAiEndpoint();if(running.current.has(room.id)||!latest.current.conversations.some(c=>c.id===room.id))return}catch(e){setStorageError(e instanceof Error?e.message:'请先配置 AI 服务。');return}
    setStorageError('')
    const base=room.messages
    const selectedQuote=quote||(retry&&room.messages[previousUserIndex]?.note?.id===note.id?room.messages[previousUserIndex]?.quote:undefined)||''
    const createdAt=Date.now()
    const noteInfo={id:note.id,title:note.title,path:note.path,format:note.format}
    const user:ConversationMessage={id:conversationId(),role:'user',content:text,note:noteInfo,createdAt,...(selectedQuote?{quote:selectedQuote.slice(0,12000)}: {})}
    const request=buildTurnContext(note,[...base,user],room.contexts,selectedQuote)
    const assistant:ConversationMessage={id:conversationId(),role:'assistant',content:'',artifactTask:note.artifactTask,state:'streaming',createdAt,provider:room.provider,note:noteInfo,replyTo:user.id,context:request.summary}
    const contextList=[...room.contexts.filter(c=>c.id!==note.id),{...noteInfo,content:prepareNoteContext(note,8000).content}]
    const task:Running={controller:new AbortController(),base:endpoint,messageId:assistant.id};running.current.set(room.id,task)
    update(room.id,c=>({...c,title:c.messages.length?c.title:text.slice(0,36),updated:Date.now(),draft:c.draft.trim()===text?'':c.draft,messages:[...base,user,assistant],contexts:contextList}))
    try {
      const data=await createChat(endpoint,{provider:room.provider,content:request.content,note:request.note,quote:request.quote,messages:request.messages,contexts:request.contexts,...(note.artifactTask?.mode==='tool'?{revisionSource:{content:note.content,format:note.format}}:note.artifactTask?{artifactGeneration:true}:{})})
      task.jobId=data.id
      if(task.cancelled||task.controller.signal.aborted||running.current.get(room.id)!==task){void cancelChat(endpoint,data.id).catch(()=>{});return}
      updateMessage(room.id,assistant.id,{jobId:data.id,jobBase:endpoint})
      await stream(room.id,task)
    } catch(reason) {
      if(running.current.get(room.id)===task) {updateMessage(room.id,assistant.id,{state:task.controller.signal.aborted?'cancelled':'error',finishedAt:Date.now(),error:reason instanceof Error?reason.message:'AI 请求失败。'});running.current.delete(room.id)}
    }
  }
  function stop() {
    const task=running.current.get(active.id)
    if(!task)return
    updateMessage(active.id,task.messageId,{state:'cancelled',finishedAt:Date.now(),error:'已停止，收到的内容已保留。'})
    task.cancelled=true
    if(task.jobId)void cancelChat(task.base,task.jobId).catch(()=>{})
    task.controller.abort();running.current.delete(active.id)
  }
  return <ChatContext.Provider value={{board,active,open,storageError,setOpen,create,remove,changeProvider,
    attach:note=>update(active.id,room=>room.attachments?.some(n=>n.id===note.id)||(room.attachments?.length??0)>=4?room:{...room,attachments:[...(room.attachments??[]),note]}),detach:id=>update(active.id,room=>({...room,attachments:(room.attachments??[]).filter(n=>n.id!==id)})),
    artifactResult:(roomId,messageId,result)=>update(roomId,room=>({...room,messages:room.messages.map(message=>message.id===messageId&&message.artifactTask?{...message,artifactTask:{...message.artifactTask,...result}}:message)})),
    select:id=>{setBoard(v=>({...v,activeId:id}));setOpen(true)},draft:text=>update(active.id,c=>({...c,draft:text})),send,stop}}>{children}</ChatContext.Provider>
}
