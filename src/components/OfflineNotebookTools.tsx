import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { FolderInput, Plus, X, ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import { LocalNotebook, localProjects } from '../lib/nativeOffline'
import { projectConnector, resolveProject } from '../services/connectors'
import type { Connector } from '../data/demo'
import { phoneNotePath, phoneFolder } from '../lib/notebookFolders'
import { blankNoteContent } from '../lib/pageNote'

export function LocalNoteCreateButton({connector,grouped,onRefresh}: {connector:Connector;grouped:boolean;onRefresh:()=>void}) {
  const [open,setOpen]=useState(false),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const navigate=useNavigate()
  async function create() {
    if(busy||!name.trim())return
    setBusy(true);setError('')
    try {
      let path=name.trim()
      if(!/\.(html|md|markdown|txt)$/i.test(path))path+='.html'
      if(grouped)path=phoneNotePath(path)
      const project=await resolveProject(connector)
      await LocalNotebook.create({projectId:project.id,path,content:blankNoteContent(path)})
      const noteId=`${connector.id}:${path}`
      onRefresh();setOpen(false);setName('');navigate(`/note/${encodeURIComponent(noteId)}`,{state:{editNewNoteId:noteId}})
    }catch(e){setError(e instanceof Error?e.message:'创建失败，文件名已保留。')}finally{setBusy(false)}
  }
  return <><button className="icon-button source-create" aria-label={`在 ${connector.name==='手机本地笔记'?'本地笔记':connector.name} 新建笔记`} title="新建笔记" onClick={()=>{setError('');setOpen(true)}}><Plus size={17}/></button>
    <Dialog.Root open={open} onOpenChange={value=>{if(!busy)setOpen(value)}}><Dialog.Portal><Dialog.Overlay className="editor-dialog-overlay"/><Dialog.Content className="editor-dialog" onEscapeKeyDown={e=>{if(busy)e.preventDefault()}} onInteractOutside={e=>{if(busy)e.preventDefault()}}>
      <header className="local-note-create-head"><div><Dialog.Title>新建笔记</Dialog.Title><Dialog.Description>{grouped ? '默认保存到「'+phoneFolder+'」。' : '创建后直接在空白页输入内容。'}</Dialog.Description></div><button className="icon-button" aria-label="关闭新建笔记" disabled={busy} onClick={()=>setOpen(false)}><X size={18}/></button></header>
      <form className="local-note-create-form" onSubmit={e=>{e.preventDefault();void create()}}><input autoFocus aria-label="新笔记文件名" placeholder="笔记名称" value={name} disabled={busy} onChange={e=>setName(e.target.value)} required maxLength={150}/>
        {error&&<p role="alert" className="interaction-error">{error}</p>}
        <div className="form-actions"><button type="button" className="paper-button" disabled={busy} onClick={()=>setOpen(false)}>取消</button><button className="paper-button primary" disabled={busy||!name.trim()}>{busy?'正在创建…':'创建'}</button></div>
      </form>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </>
}

export function OfflineFolderImport({connectors,onSave,onRefresh}: {connectors:Connector[];onSave:(next:Connector[])=>boolean;onRefresh:()=>void}) {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  async function importFolder() {
    if(busy)return
    setBusy(true);setError('');setMessage('')
    try {
      const result=await LocalNotebook.importFolder()
      if(result.cancelled)return
      const added=(await localProjects()).find(p=>p.id===result.project?.id)
      if(!added)throw new Error('未找到导入的笔记本。')
      const connector=projectConnector(added)
      if(!onSave([...connectors.filter(c=>c.id!==connector.id),connector]))throw new Error('笔记已导入，但来源配置未保存。')
      onRefresh();setMessage(`已导入 ${result.files??0} 个文件${result.skipped?`，跳过 ${result.skipped} 个不支持的文件`:''}。在手机中编辑的是副本。`)
    }catch(e){setError(e instanceof Error?e.message:'导入失败。')}finally{setBusy(false)}
  }
  return <><button className="settings-row settings-action" disabled={busy} onClick={()=>void importFolder()}><span className="setting-symbol"><FolderInput size={23}/></span><span><strong>{busy?'正在导入…':'导入文件夹'}</strong><small>复制手机文件夹到本地笔记，原文件保留</small></span><ChevronRight size={18}/></button>{(message||error)&&<p className={`status-message ${error?'status-failure':'status-success'}`} role={error?'alert':'status'}>{error||message}</p>}</>
}
