import {useState} from 'react'
import * as Popover from '@radix-ui/react-popover'
import {Check,FileText,Plus} from 'lucide-react'
import {useNotebookLinks} from '../context/notebookLinks'
import {useChat} from '../context/chatContext'
export default function LinkedNotePicker(){
 const links=useNotebookLinks(),chat=useChat(),selected=chat.active.attachments??[],[query,setQuery]=useState('')
 const choices=(links?.choices??[]).filter(n=>`${n.title} ${n.path}`.toLowerCase().includes(query.trim().toLowerCase()))
 return <Popover.Root onOpenChange={open=>{if(!open)setQuery('')}}><Popover.Trigger asChild><button type="button" className="chat-attach-trigger icon-button" aria-label="关联其他笔记" title="关联其他笔记"><Plus size={19}/></button></Popover.Trigger><Popover.Portal><Popover.Content className="chat-note-picker" aria-label="选择关联笔记" onOpenAutoFocus={event=>event.preventDefault()} side="top" align="end" sideOffset={8} collisionPadding={10}>
  <strong>当前目录的笔记</strong><input aria-label="搜索关联笔记" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索笔记…"/>
  <div className="chat-note-picker-list">{!choices.length&&<p>{query?'没有匹配的笔记':'当前目录没有其他笔记'}</p>}{choices.map(n=>{const checked=selected.some(v=>v.id===n.id);return <button key={n.id} type="button" role="checkbox" aria-checked={checked} aria-label={`关联 ${n.title}`} disabled={!checked&&selected.length>=4} onClick={()=>checked?chat.detach(n.id):chat.attach(n)}><FileText size={15}/><span>{n.title}<small>{n.path}</small></span>{checked&&<Check size={14}/>}</button>})}</div><small>最多关联 4 份，发送时读取最新内容；长文会截取。</small>
 </Popover.Content></Popover.Portal></Popover.Root>
}
