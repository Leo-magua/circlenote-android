import { BrowseDock, BrowseHeader, BrowseTitle } from './BrowseChrome'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { FileText, Maximize2 } from 'lucide-react'
import type { Connector, DemoNote } from '../data/demo'
import type { ArtifactLedger } from '../services/artifacts'
import { readArtifact } from '../services/artifacts'
import { loadFile } from '../services/connectors'
import { isProgressFile, projectResults, publishedResults, resultHref } from '../lib/resultTimeline'

interface Props {
  navigation: ReactNode; capture: ReactNode
  notes:DemoNote[]; connectors:Connector[]; artifacts:Record<string,ArtifactLedger>
  loading:boolean; sourceError:boolean; split:boolean; refresh:()=>void; onOpen:()=>void
  project:string; onProject:(project:string)=>void
}
export default function ResultTimeline({navigation,capture,notes,connectors,artifacts,loading,sourceError,split,refresh,onOpen,project,onProject}:Props){
  const [loaded,setLoaded]=useState<{key:string;content:Map<string,string>;error:boolean}>({key:'',content:new Map(),error:false})
  // Only reread a project file when its connector, source revision or active version changes.
  const files=useMemo(()=>notes.filter(n=>isProgressFile(n,connectors.find(c=>c.id===n.connectorId))),[notes,connectors])
  const versions=files.map(n=>artifacts[n.id]?.currentId || '').join('|')
  const loadKey=files.map(n=>n.id).join('|')+'::'+versions
  useEffect(()=>{
    const controller=new AbortController()
    const reads=files.map(async (note,index)=>{
      const c=connectors.find(c=>c.id===note.connectorId)!
      const version=versions.split('|')[index]
      const text=version?(await readArtifact(c,note,version)).content:(await loadFile(c,note,controller.signal)).original
      return [note.id,text] as const
    })
    Promise.allSettled(reads).then(results=>{
      if(controller.signal.aborted)return
      setLoaded({key:loadKey,content:new Map(results.flatMap(r=>r.status==='fulfilled'?[r.value]:[])),error:results.some(r=>r.status==='rejected')})
    })
    return ()=>controller.abort()
  },[files,connectors,versions,loadKey])
  const {content,error}=loaded
  const pending=loaded.key!==loadKey
  const events=useMemo(()=>{
    const byId=new Map(notes.map(n=>[n.id,n] as const))
    return [...files.flatMap(n=>projectResults(n,content.get(n.id)||'',byId)),...publishedResults(notes,artifacts)]
      .sort((a,b)=>b.day.localeCompare(a.day)||b.time.localeCompare(a.time)||a.key.localeCompare(b.key))
  },[content,notes,files,artifacts])
  const topics=[...new Set(events.map(e=>e.project))]
  const filtered=events.filter(e=>!project||e.project===project)
  const days=[...new Set(filtered.map(e=>e.day))]
  return <section id="notebook-timeline" className="result-timeline" aria-label="项目时间轴">
    <BrowseHeader refresh={refresh} label="刷新时间轴" busy={loading || pending}>
      {split && <Link className="icon-button" to="/timeline" aria-label="铺满时间轴"><Maximize2 size={16}/></Link>}
    </BrowseHeader>
    <div className="timeline-scroll">
      <BrowseTitle title="时间轴">{filtered.length} 条记录 · {days.length} 天</BrowseTitle>
      {topics.length>0&&<div className="timeline-projects" aria-label="筛选项目">{['',...topics].map(t=><button key={t} onClick={()=>onProject(t)} aria-pressed={project===t}>{t||'全部项目'}</button>)}</div>}
      {!days.length&&<p className="paper-empty" role="status">{pending||loading?'正在读取项目进展…':'暂无阶段结果。已保存的笔记版本和项目脉络中的日期节点会显示在这里。'}</p>}
      {days.map(day=><section className="timeline-day" key={day}><h2><time dateTime={day}>{Number(day.slice(5,7))} 月 {Number(day.slice(8))} 日</time><small>{day.slice(0,4)}</small></h2>
        {filtered.filter(e=>e.day===day).map(e=><Link key={e.key} className="timeline-result" to={resultHref(e)} onClick={onOpen}>
          <time>{e.time||'当日'}</time><div className="result-body"><small>{e.project}{e.project !== '笔记版本' && ' · ' + e.kind}</small><h3>{e.title}</h3>
          {e.summary&&<p>{e.summary}</p>}<span className="result-file"><FileText size={13}/>{e.note.path?.split('/').pop() || e.note.title}</span></div></Link>)}</section>)}
      {(error||sourceError)&&<p role="status" className="timeline-source-status">部分来源未连接 <button onClick={refresh}>重新读取</button></p>}
    </div>
    <BrowseDock navigation={navigation} capture={capture}/>
  </section>
}
