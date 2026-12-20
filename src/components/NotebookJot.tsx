import { useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { useNavigate } from 'react-router'
import { X } from 'lucide-react'
import type { Connector, DemoNote } from '../data/demo'
import { isOfflineApp, LocalNotebook } from '../lib/nativeOffline'
import { connectorBase, loadFile, resolveProject, saveFile } from '../services/connectors'
import { listArtifacts, readArtifact, saveArtifact } from '../services/artifacts'
import { pcNotebook } from '../lib/pcNotebook'
import { connectorRequest } from '../services/connectorRequest'
import { conversationId } from '../lib/chatSessions'
import { isProgressFile } from '../lib/resultTimeline'
import { phoneNotePath } from '../lib/notebookFolders'
import EditorVoiceInput from './EditorVoiceInput'

const draftKey=pcNotebook?'circlenote.quick-jot.pc.v1':'circlenote.quick-jot.v1'
export default function NotebookJot({notes,connectors,close,refresh,grouped}:{grouped:boolean;notes:DemoNote[];connectors:Connector[];close:()=>void;refresh:()=>void}){
  const navigate=useNavigate(),editor=useRef<HTMLTextAreaElement>(null)
  const [text,setText]=useState(()=>{try{return sessionStorage.getItem(draftKey)||''}catch{return ''}})
  const [target,setTarget]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const writable=connectors.filter(c=>c.type!=='云端目录'&&(connectorBase(c)===location.origin||c.id===pcNotebook?.id))
  const records=notes.filter(n=>writable.some(c=>c.id===n.connectorId&&isProgressFile(n,c)))
  const created=useRef<{path:string;connectorId:string;blankCreated?:boolean} | undefined>(undefined)
  function change(value:string){setText(value);try{sessionStorage.setItem(draftKey,value)}catch{/* keep draft in the editor */}}
  async function save(){
    const raw=text.trim();if(!raw||busy)return
    setBusy(true);setError('')
    try{
      const record=records.find(n=>n.id===target)
      const connector=record?writable.find(c=>c.id===record.connectorId):writable.find(c=>c.projectId==='CircleNote')||writable[0]
      if(!connector)throw new Error('请先连接一个可写的本地笔记目录。')
      const now=new Date(),pad=(n:number)=>String(n).padStart(2,'0')
      const day=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate()),time=pad(now.getHours())+':'+pad(now.getMinutes())
      const title=raw.split('\n')[0].slice(0,50)
      let id:string
      if(record){
        const source=await loadFile(connector,record)
        const ledger=(await listArtifacts(connector))[record.path!]
        const currentId=ledger?.currentId??null
        const current=currentId?await readArtifact(connector,record,currentId):undefined
        if(current && !/^(\.md|\.markdown|\.txt)$/i.test(current.format))throw new Error('这份记录的当前版本不是 Markdown，请保存为独立笔记。')
        const visible=current?.content??source.original
        const content=visible.trimEnd()+'\n\n## '+day+' '+time+' · '+title+'\n\n'+raw+'\n'
        await saveArtifact(connector,record,{requestId:conversationId(),parentId:currentId,expectedCurrent:currentId,expectedSource:source.original,expectedContent:visible,updateSource:true,content,format:source.ext,title,provenance:{kind:'project-checkpoint'}})
        id=record.id
      }else{
        const project=await resolveProject(connector)
        if(!created.current || created.current.connectorId!==connector.id){
          const base=[...title].filter(ch=>ch.charCodeAt(0)>=32&&!'\\/:*?"<>|.'.includes(ch)).join('').slice(0,32)||'记一笔'
          const local=isOfflineApp&&connectorBase(connector)===location.origin
          const path=(local?'拾念/记一笔/'+day+'/':'')+base+'-'+crypto.randomUUID().slice(0,8)+'.md'
          created.current={connectorId:connector.id,path:local&&grouped&&connector.path==='CircleNote'?phoneNotePath(path):path}
        }
        const file=created.current
        id=connector.id+':'+file.path
        if(connector.id===pcNotebook?.id){
          const result=await connectorRequest<{path:string}>(connectorBase(connector),'/api/circlenote/jot',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({projectId:project.id,path:file.path,content:raw+'\n'})
          })
          if(result.path!==file.path)throw new Error('电脑未确认保存结果，草稿已保留。')
        }else if(isOfflineApp)await LocalNotebook.create({projectId:project.id,path:file.path,content:raw+'\n'})
        else{
          if(!file.blankCreated){
            const res=await fetch('/api/desktop/notes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:project.id,path:file.path})})
            if(!res.ok)throw new Error('当前服务未能创建笔记，草稿已保留。')
            file.blankCreated=true
          }
          const note={id,connectorId:connector.id,path:file.path,title,folders:[],original:'',updated:''}
          await saveFile(connector,note,raw+'\n','')
        }
      }
      change('');refresh();close();navigate('/note/'+encodeURIComponent(id)+(record?'?view=timeline':''))
    }catch(e){setError(e instanceof Error?e.message:'保存失败，草稿已保留。')}finally{setBusy(false)}
  }
  return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)close()}}><Dialog.Portal><Dialog.Content className="jot-dialog" aria-describedby={undefined}>
    <header><Dialog.Title>记一笔</Dialog.Title><button className="icon-button" aria-label="关闭记一笔" disabled={busy} onClick={close}><X size={20}/></button></header>
    <textarea autoFocus ref={editor} value={text} onChange={e=>change(e.target.value)} disabled={busy} placeholder="此刻在想什么？" aria-label="手记正文"/>
    {error&&<p role="alert">{error}</p>}
    <footer><select aria-label="保存位置" disabled={busy} value={target} onChange={e=>setTarget(e.target.value)}><option value="">独立笔记</option>{records.map(n=><option key={n.id} value={n.id}>项目进展 · {n.title}</option>)}</select>
      <EditorVoiceInput editorRef={editor} disabled={busy} onChange={change}/><button className="paper-button primary" disabled={busy||!text.trim()} onClick={()=>void save()}>{busy?'保存中…':'保存'}</button></footer>
  </Dialog.Content></Dialog.Portal></Dialog.Root>
}
