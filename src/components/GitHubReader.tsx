import { useEffect, useRef, useState } from 'react'
import { projectPages } from '../hooks/useProjectPages'
import { githubNoteExt, stripGitHubNoteExt } from '../lib/githubDirectory'
import type { DemoNote } from '../data/demo'
import NotePage from '../pages/NotePage'

interface Props {
  id:string; expanded:boolean; directoryVisible:boolean; revision:number
  onToggleDirectory:()=>void; refresh:(online?:boolean,force?:boolean)=>Promise<boolean|undefined>
}

export default function GitHubReader({id,revision,expanded,directoryVisible,onToggleDirectory,refresh}: Props) {
  const [retry,reload] = useState(0)
  const [note,setNote] = useState<DemoNote>()
  const [error,setError] = useState('')
  const editing = useRef(false)
  const forceNext = useRef(false)
  const parsed = /^github:([a-f0-9]{40})\/(.+)$/.exec(id)
  const sourceId = parsed?.[1] ?? ''
  const fileName = parsed?.[2] ?? ''
  useEffect(() => {
    let live = true
    let request = 0
    const read = async (automatic = false, force = false) => {
      if (automatic && editing.current) return
      const ticket = ++request
      try {
        if (!sourceId || !fileName) throw new Error('目录路径无效。')
        const page = await projectPages.read({id:sourceId,name:fileName,force})
        if (!live || request !== ticket) return
        const parts = fileName.split('/')
        const leaf = parts.pop()!
        const ext = githubNoteExt(leaf)
        const title = stripGitHubNoteExt(leaf)
        setError('')
        setNote(previous => {
          if (previous && (editing.current || (automatic && (page.draft || previous.github?.sha === page.sha)))) return previous
          return {id,title,path:fileName,connectorId:sourceId,original:page.html,real:true,editable:true,
            folders:parts,updated:page.status,ext,github:page}
        })
      } catch (e) {
        if (live && request === ticket) setError(e instanceof Error ? e.message : '文件读取失败')
      }
    }
    const force = forceNext.current
    forceNext.current = false
    void read(false, force)
    const foreground = () => { if (!document.hidden) void read(true, false) }
    document.addEventListener('visibilitychange',foreground)
    window.addEventListener('online',foreground)
    return () => {
      live = false
      document.removeEventListener('visibilitychange',foreground)
      window.removeEventListener('online',foreground)
    }
  },[id,sourceId,fileName,retry,revision])
  const retryRead = () => { editing.current=false; forceNext.current=true; setNote(undefined); reload(n=>n+1) }
  if (!note) return <section className="workspace-empty"><h2>{error || '正在读取云端笔记…'}</h2>
    {error && <><button className="paper-button" onClick={retryRead}>重试</button>
      <button className="paper-button" onClick={onToggleDirectory}>笔记目录</button></>}
  </section>
  return <NotePage key={note.github!.sha + ':' + retry} note={note} expanded={expanded}
    directoryVisible={directoryVisible} onToggleDirectory={onToggleDirectory}
    onReload={retryRead} onProjectChange={()=>void refresh(false)}
    onProjectBusy={value=>{editing.current=value}} projectError={error}
    githubAnnotations={sourceId && fileName ? {sourceId, name:fileName, connected:note.github!.connected} : undefined}/>
}
