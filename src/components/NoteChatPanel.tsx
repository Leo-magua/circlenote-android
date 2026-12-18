import {useRef,useState} from 'react'
import type {ReactNode} from 'react'
import {FileText,GripHorizontal,Square,X} from 'lucide-react'
import {useChat} from '../context/chatContext'
import {useNotebookLinks} from '../context/notebookLinks'
import type {ChatNote,ConversationMessage} from '../lib/chatSessions'
import ChatTimeline from './ChatTimeline'
import ChatRoomMenu from './ChatRoomMenu'
import HermesModelPicker from './HermesModelPicker'
import LinkedNotePicker from './LinkedNotePicker'
import {useChatPanelLayout} from '../hooks/useChatPanelLayout'
import type {PanelAction} from '../lib/chatPanelLayout'
const resizeHandles:{action:PanelAction;label:string}[]=[{action:'n',label:'顶部'},{action:'ne',label:'右上角'},{action:'e',label:'右侧'},{action:'se',label:'右下角'},{action:'s',label:'底部'},{action:'sw',label:'左下角'},{action:'w',label:'左侧'},{action:'nw',label:'左上角'}]
interface Props {note:ChatNote;quote:string;onSend:(retry?:boolean)=>Promise<void>;children?:ReactNode;notice?:string;onSaveHtml?:(content:string,message:ConversationMessage)=>void}
export default function NoteChatPanel({note,onSend,children,notice,onSaveHtml}:Props){
 const {ref:panelRef,rect,moving,handle}=useChatPanelLayout(),chat=useChat(),links=useNotebookLinks(),room=chat.active
 const busy=room.messages.some(m=>m.state==='streaming'),locks=useRef(new Set<string>()),[preparing,setPreparing]=useState(new Set<string>()),[modelError,setModelError]=useState('')
 const attachments=(room.attachments??[]).filter(n=>n.id!==links?.currentId)
 async function submit(retry=false){const id=room.id;if(busy||locks.current.has(id))return;locks.current.add(id);setPreparing(new Set(locks.current));try{await onSend(retry)}finally{locks.current.delete(id);setPreparing(new Set(locks.current))}}
 return <aside ref={panelRef} className={`real-chat floating-chat ${moving?'floating-chat-adjusting':''}`} aria-label="AI 对话" style={rect?{left:rect.x,top:rect.y,width:rect.width,height:rect.height,right:'auto',bottom:'auto'}:undefined}>
  <header><button type="button" className="chat-move-handle" aria-label="移动 AI 对话窗口" title="拖动移动；方向键微调，Shift 加快" {...handle('move')}><GripHorizontal size={17}/></button><ChatRoomMenu side="bottom"/><button type="button" className="icon-button chat-close" onClick={()=>chat.setOpen(false)} aria-label="关闭对话"><X size={16}/></button></header>
  <div className="chat-panel-body"><ChatTimeline key={room.id} messages={room.messages} provider={room.provider} busy={busy} onRetry={()=>void submit(true)} saveForNoteId={note.id} onSaveHtml={onSaveHtml}/>{(notice||chat.storageError||modelError)&&<p className="interaction-error" role="alert">{notice||chat.storageError||modelError}</p>}</div>
  <div className="chat-composer-field">{children}<div className="chat-note-tags" aria-label="本轮关联笔记"><span className="chat-note-tag chat-note-tag-current" title={`当前笔记：${note.path}`}><FileText size={11}/><span>{note.title}</span></span>{attachments.map(n=><span className="chat-note-tag" key={n.id} title={n.path}><FileText size={11}/><span>{n.title}</span><button type="button" aria-label={`移除关联：${n.title}`} onClick={()=>chat.detach(n.id)}><X size={11}/></button></span>)}</div><textarea aria-label="AI 对话输入" maxLength={12000} placeholder="输入问题…" value={room.draft} onChange={e=>chat.draft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.nativeEvent.isComposing){e.preventDefault();void submit()}}}/></div>
  <footer className="chat-composer-actions"><HermesModelPicker onError={setModelError}/><span className="chat-composer-spacer"/><LinkedNotePicker/>{busy?<button type="button" className="paper-button primary chat-send-button" onClick={chat.stop}><Square size={13}/>停止</button>:<button type="button" className="paper-button primary chat-send-button" disabled={preparing.has(room.id)||!room.draft.trim()} onClick={()=>void submit()}>{preparing.has(room.id)?'载入…':'发送'}</button>}</footer>
  {resizeHandles.map(({action,label})=><button key={action} type="button" className={`chat-resize-handle chat-resize-${action}`} tabIndex={action==='se'?0:-1} aria-label={`调整对话窗口尺寸（${label}）`} title="拖动调整尺寸；方向键微调，Shift 加快" {...handle(action)}>{action==='se'&&<span aria-hidden="true"/>}</button>)}
 </aside>
}
