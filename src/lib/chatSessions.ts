export type ChatProviderId = 'hermes' | 'codex'
export interface ChatNote { id: string; title: string; path: string; format: string }
export interface ChatAnnotation { quote:string; text:string }
export interface ArtifactTask {requestId:string;noteId:string;parentId:string|null;expectedCurrent:string|null;annotations?:ChatAnnotation[];mode?:'tool';expectedSource?:string;expectedContent?:string;format?:string;annotationSession?:string;revisionContent?:string;savedVersionId?:string;savedNumber?:number;error?:string}
export interface NoteContext extends ChatNote { content: string; annotations?:ChatAnnotation[]; artifactTask?:ArtifactTask; linkedNotes?:NoteContext[] }
export interface TurnContextSummary {
  note: ChatNote; currentChars: number; originalChars: number; quoteChars: number
  historyMessages: number; historyTurns: number; omittedMessages: number; truncatedMessages: number
  historicalNotes: { note: ChatNote; chars: number }[]
  annotationCount?:number; annotationTotal?:number; annotationChars?:number; annotationTruncated?:number
}
export interface ConversationMessage {
  id: string; role: 'user' | 'assistant'; content: string; artifactTask?:ArtifactTask; quote?: string; note?: ChatNote
  state?: 'streaming' | 'completed' | 'error' | 'cancelled'; status?: string; jobId?: string; jobBase?:string; error?: string
  createdAt?: number; finishedAt?: number; provider?: ChatProviderId; replyTo?: string; context?: TurnContextSummary
}
export interface Conversation {
  id: string; title: string; provider: ChatProviderId; created: number; updated: number
  messages: ConversationMessage[]; contexts: NoteContext[]; draft: string; attachments?:ChatNote[]
}
export interface ChatBoard { version: 2; activeId: string; conversations: Conversation[] }
export const CHAT_BOARD_KEY = 'circlenote.conversations.v2'
export function conversationId(): string {
  // getRandomValues is available on the phone's HTTP Tailscale address.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('')
}
export function newConversation(provider: ChatProviderId = 'hermes'): Conversation {
  return { id: conversationId(), title: '新对话', provider, created: Date.now(), updated: Date.now(), messages: [], contexts: [], draft: '', attachments:[] }
}
export function removeConversation(board:ChatBoard,id:string):ChatBoard {
  const removed=board.conversations.find(room=>room.id===id)
  if(!removed)return board
  const conversations=board.conversations.filter(room=>room.id!==id)
  if(!conversations.length)conversations.push(newConversation(removed.provider))
  const recent=[...conversations].sort((a,b)=>b.updated-a.updated)[0]
  return {...board,conversations,activeId:board.activeId===id?recent.id:board.activeId}
}
function isMessage(value: unknown): value is ConversationMessage {
  if (!value || typeof value !== 'object') return false
  const m = value as ConversationMessage
  if(m.artifactTask && (typeof m.artifactTask.requestId!=='string'||! /^[a-f0-9]{32}$/.test(m.artifactTask.requestId)||typeof m.artifactTask.noteId!=='string'||![m.artifactTask.parentId,m.artifactTask.expectedCurrent].every(id=>id===null||typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))||(m.artifactTask.annotations!==undefined&&(!Array.isArray(m.artifactTask.annotations)||m.artifactTask.annotations.some(a=>!a||typeof a.quote!=='string'||typeof a.text!=='string')))))return false
  return typeof m.id === 'string' && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' &&
    (m.quote === undefined || typeof m.quote === 'string') &&
    (m.note === undefined || isNote(m.note)) &&
    (m.state === undefined || ['streaming', 'completed', 'error', 'cancelled'].includes(m.state)) &&
    (m.jobBase === undefined || typeof m.jobBase === 'string' && m.jobBase.length<=2048) &&
    (m.jobId === undefined || typeof m.jobId === 'string' && /^[a-f0-9]{32}$/.test(m.jobId))
}
function isContext(value: unknown): value is TurnContextSummary {
  if(!value||typeof value!=='object')return false
  const context=value as TurnContextSummary
  return isNote(context.note)&&['currentChars','originalChars','quoteChars','historyMessages','historyTurns','omittedMessages','truncatedMessages'].every(k=>Number.isFinite((context as unknown as Record<string,unknown>)[k]))&&Array.isArray(context.historicalNotes)&&context.historicalNotes.every(n=>n&&isNote(n.note)&&Number.isFinite(n.chars))
}
function isNote(value: unknown): value is ChatNote {
  if (!value || typeof value !== 'object') return false
  return ['id','title','path','format'].every(k=>typeof (value as Record<string,unknown>)[k] === 'string')
}
export function loadChatBoard(storage: Pick<Storage, 'getItem' | 'key' | 'length'>): ChatBoard {
  try {
    const board = JSON.parse(storage.getItem(CHAT_BOARD_KEY) || 'null') as ChatBoard | null
    if (board?.version === 2 && Array.isArray(board.conversations) && board.conversations.length && board.conversations.every(c =>
      typeof c.id === 'string' && typeof c.title === 'string' && ['hermes','codex'].includes(c.provider) &&
      Number.isFinite(c.created) && Number.isFinite(c.updated) && typeof c.draft === 'string' &&
      Array.isArray(c.messages) && c.messages.every(isMessage) && Array.isArray(c.contexts) && c.contexts.every(n=>isNote(n)&&typeof n.content==='string'))) {
      return { ...board, activeId: board.conversations.some(c=>c.id===board.activeId) ? board.activeId : board.conversations[0].id,
        conversations: board.conversations.map(c=>({...c,attachments:Array.isArray(c.attachments)?c.attachments.filter(isNote).slice(0,4):[],messages:c.messages.map(m=>({...m,...(m.state==='streaming'&&!m.jobId?{state:'error' as const,error:'请求尚未建立，点击重试。'}:{}),createdAt:Number.isFinite(m.createdAt)?m.createdAt:undefined,context:isContext(m.context)?m.context:undefined}))})) }
    }
  } catch { /* Keep legacy data available for migration. */ }
  const conversations: Conversation[] = []
  for (let i=0;i<storage.length;i++) {
    const key=storage.key(i)
    if (!key?.startsWith('circlenote.interaction.v1:')) continue
    try {
      const old=JSON.parse(storage.getItem(key)||'null')
      const path=key.slice(key.lastIndexOf(':')+1),title=path.split('/').pop()?.replace(/\.[^.]+$/,'')||'旧笔记'
      for (const provider of ['hermes','codex'] as const) {
        const messages=old?.conversations?.[provider]
        if (!Array.isArray(messages) || !messages.length || messages.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string')) continue
        const room=newConversation(provider);room.id=`legacy:${key}:${provider}`;room.title=`${title} · ${messages.find(m=>m.role==='user')?.content.slice(0,24)||'导入对话'}`
        room.messages=messages.map((m,index)=>({id:`${room.id}:${index}`,role:m.role,content:m.content,...(typeof m.quote==='string'?{quote:m.quote}:{}),note:{id:key,title,path,format:path.slice(path.lastIndexOf('.'))}}))
        conversations.push(room)
      }
    } catch { /* One damaged legacy note must not hide other conversations. */ }
  }
  const room=newConversation();conversations.unshift(room)
  return {version:2,activeId:room.id,conversations}
}
export function contextsForTurn(contexts: NoteContext[], current: ChatNote): NoteContext[] {
  return contexts.filter(n=>n.id!==current.id).slice(-4).map(n=>({...n,content:n.content.slice(0,8000)}))
}
function selectMessagesForTurn(messages: ConversationMessage[]) {
  const latest=messages.at(-1)
  if(!latest||latest.role!=='user')return {messages:[],included:[] as ConversationMessage[]}
  const turns: ConversationMessage[][]=[]
  let question: ConversationMessage|undefined
  for(const message of messages.slice(0,-1)) {
    if(message.role==='user')question=message
    else if(question&&(!message.replyTo||message.replyTo===question.id)&&(message.state===undefined||message.state==='completed')&&message.content.trim()) {
      turns.push([question,message]);question=undefined
    }
  }
  const serialize=(message: ConversationMessage)=>({role:message.role,content:message.content.slice(0,12000),...(message.quote?{quote:message.quote.slice(0,12000)}:{}),...(message.note?{note:{id:message.note.id,title:message.note.title,path:message.note.path,format:message.note.format}}:{})})
  const included=[latest],selected=[serialize(latest)]
  for(const turn of turns.reverse()) {
    const pair=turn.map(serialize)
    if(selected.length+2>36||JSON.stringify([...pair,...selected]).length>60000)break
    selected.unshift(...pair);included.unshift(...turn)
  }
  return {messages:selected,included}
}
export function messagesForTurn(messages: ConversationMessage[]) {
  return selectMessagesForTurn(messages).messages
}
/** Budget body and annotation data together, retaining the newest written notes. */
export function prepareNoteContext(note:NoteContext,limit=80000) {
  const eligible=(note.annotations??[]).filter(a=>a&&typeof a.quote==='string'&&typeof a.text==='string'&&a.text.trim())
  const prefix='\n\n<当前笔记批注JSON>\n',suffix='\n</当前笔记批注JSON>\n'
  const budget=Math.max(0,Math.min(12000,Math.floor(limit/2))-prefix.length-suffix.length)
  const annotations:ChatAnnotation[]=[]
  let truncated=0
  for(const annotation of eligible.slice().reverse()) {
    let quote=annotation.quote.slice(0,2000),text=annotation.text.slice(0,4000)
    const available=budget-JSON.stringify(annotations).length-32
    if(available<64)break
    if(JSON.stringify([...annotations,{quote,text}]).length>budget){
      quote=quote.slice(0,Math.floor(available/3));text=text.slice(0,available-quote.length)
      while(JSON.stringify([...annotations,{quote,text}]).length>budget&&text.length)text=text.slice(0,Math.max(0,text.length-(JSON.stringify([...annotations,{quote,text}]).length-budget)))
      while(JSON.stringify([...annotations,{quote,text}]).length>budget&&quote.length)quote=quote.slice(0,Math.max(0,quote.length-(JSON.stringify([...annotations,{quote,text}]).length-budget)))
    }
    if(!text.trim())break
    annotations.push({quote,text})
    if(quote.length<annotation.quote.length||text.length<annotation.text.length)truncated++
  }
  const data=annotations.length?JSON.stringify(annotations):'',section=data?prefix+data+suffix:''
  const body=note.content.slice(0,Math.max(0,limit-section.length))
  return {annotations,content:body+section,bodyChars:body.length,annotationCount:annotations.length,annotationTotal:eligible.length,annotationChars:data.length,annotationTruncated:truncated}
}
export function buildTurnContext(note: NoteContext,messages: ConversationMessage[],storedNotes: NoteContext[],quote='') {
  const selected=selectMessagesForTurn(messages),contexts=contextsForTurn(note.linkedNotes??storedNotes,note).map(n=>({id:n.id,title:n.title,path:n.path,format:n.format,content:prepareNoteContext(n,8000).content}))
  const original=note.content,noteInfo={id:note.id,title:note.title,path:note.path,format:note.format}
  const prepared=prepareNoteContext(note),content=prepared.content
  const summary: TurnContextSummary={note:noteInfo,currentChars:prepared.bodyChars,originalChars:original.length,quoteChars:quote.slice(0,12000).length,
    historyMessages:Math.max(0,selected.messages.length-1),historyTurns:selected.messages.filter(m=>m.role==='assistant').length,
    omittedMessages:messages.length-selected.included.length,truncatedMessages:selected.included.filter(m=>m.content.length>12000||(m.quote?.length??0)>12000).length,
    annotationCount:prepared.annotationCount,annotationTotal:prepared.annotationTotal,annotationChars:prepared.annotationChars,annotationTruncated:prepared.annotationTruncated,
    historicalNotes:contexts.map(({content,...info})=>({note:info,chars:content.length}))}
  return {note:noteInfo,content,messages:selected.messages,contexts,quote:quote.slice(0,12000),summary}
}
export function parseSse(buffer: string): { events: string[]; rest: string } {
  const frames=buffer.replace(/\r\n/g,'\n').split('\n\n')
  return {events:frames.slice(0,-1).flatMap(frame=>{const data=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart());return data.length?[data.join('\n')]:[]}),rest:frames.at(-1)||''}
}
