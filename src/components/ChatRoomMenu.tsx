import { useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { Check, ChevronDown, History, Plus, Trash2 } from 'lucide-react'
import { useChat } from '../context/chatContext'
import type { Conversation } from '../lib/chatSessions'

export default function ChatRoomMenu({side='top'}:{side?:'top'|'bottom'}) {
  const chat=useChat()
  const [open,setOpen]=useState(false),[deleting,setDeleting]=useState<Conversation|null>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  const rooms=chat.board.conversations.filter(room=>room.messages.length||room.draft.trim()).sort((a,b)=>b.updated-a.updated)
  return <>
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild><button ref={trigger} type="button" className="chat-room-trigger" aria-label="打开对话列表"><History size={14}/><span>对话</span><ChevronDown size={12}/></button></Popover.Trigger>
      <Popover.Portal><Popover.Content className="chat-room-menu" aria-label="对话列表" side={side} align="start" sideOffset={10} collisionPadding={10} onCloseAutoFocus={e=>{if(deleting)e.preventDefault()}}>
        <button type="button" className="chat-room-create" onClick={()=>{chat.create();setOpen(false)}}><Plus size={16}/>新建对话</button>
        <div className="chat-room-list" role="list" aria-label="历史对话">
          {!rooms.length&&<p className="chat-room-empty">暂无历史对话</p>}
          {rooms.map(room=><div role="listitem" className={`chat-room-row ${room.id===chat.active.id?'chat-room-current':''}`} key={room.id}>
            <button type="button" className="chat-room-select" aria-label={`切换对话：${room.title}`} aria-current={room.id===chat.active.id?'true':undefined} onClick={()=>{chat.select(room.id);setOpen(false)}}><span title={room.title}>{room.title}</span>{room.id===chat.active.id&&<Check size={13}/>}</button>
            <button type="button" className="chat-room-delete" aria-label={`删除对话：${room.title}`} title="删除对话" onClick={()=>{setDeleting(room);setOpen(false)}}><Trash2 size={14}/></button>
          </div>)}
        </div>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
    <AlertDialog.Root open={!!deleting} onOpenChange={value=>{if(!value)setDeleting(null)}}>
      <AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay"/><AlertDialog.Content className="editor-dialog chat-delete-dialog" onCloseAutoFocus={e=>{e.preventDefault();trigger.current?.focus({preventScroll:true})}}>
        <AlertDialog.Title>删除这段对话？</AlertDialog.Title>
        <AlertDialog.Description><span className="chat-delete-title">{deleting?.title}</span>消息、草稿和关联上下文将从当前浏览器删除，无法恢复。{deleting?.messages.some(m=>m.state==='streaming')&&' 正在生成的回复也会停止。'}</AlertDialog.Description>
        <div className="form-actions"><AlertDialog.Cancel className="paper-button">取消</AlertDialog.Cancel><AlertDialog.Action className="paper-button chat-delete-confirm" onClick={()=>{if(deleting)chat.remove(deleting.id)}}>删除对话</AlertDialog.Action></div>
      </AlertDialog.Content></AlertDialog.Portal>
    </AlertDialog.Root>
  </>
}
