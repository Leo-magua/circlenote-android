import type { Connector, DemoNote } from '../data/demo'
import type { ArtifactLedger } from '../services/artifacts'
import { relativeNotePath } from './noteResources'

export interface TimelineResult {
  key: string
  day: string
  time: string
  project: string
  title: string
  summary: string
  kind: '项目节点' | '阶段产物' | '保存版本'
  note: DemoNote
  hash?: string
  heading?: string
  version?: string
}
export function isProgressFile(note: DemoNote, connector?: Connector) {
  const path = connector?.path?.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  return /\.(md|markdown)$/i.test(note.path || '') &&
    (note.folders.includes('项目脉络') || path === '项目脉络' || connector?.projectId === '项目脉络')
}
// Only explicitly dated headings create events. Edits to a file do not imply a result.
export function projectResults(record: DemoNote, body: string, notes: Map<string,DemoNote>): TimelineResult[] {
  const headings = [...body.matchAll(/^## (\d{4}-\d\d-\d\d)(?: (\d\d:\d\d))? [·・] (.+)$/gm)]
  return headings.map((heading, i) => {
    const [,day,time='',title]=heading
    const lines=body.slice(heading.index!+heading[0].length,headings[i+1]?.index ?? body.length).trim().split(/\r?\n/)
    const link=lines.map(s=>s.match(/^\[(?:产物|阶段产物|交付物)\]\(([^)]+)\)$/)).find(Boolean)
    const ref=link && relativeNotePath(link[1],record.path || '')
    const artifact=ref ? notes.get(record.connectorId+':'+ref.path) : undefined
    return {
      key: record.id+'#'+heading[0]+'-'+i, day,time, project:record.title,title:title.trim(),
      summary:lines.filter(s=>s.trim()&&!/^(?:>|\[|#|<!--)/.test(s.trim())).join(' ').trim(),
      kind: artifact?'阶段产物':'项目节点', note:artifact || record,
      hash:artifact && ref ? ref.hash : undefined, heading:artifact ? undefined : heading[0].slice(3)
    }
  })
}
export function publishedResults(notes: DemoNote[], ledgers:Record<string,ArtifactLedger>):TimelineResult[]{
  return notes.flatMap(note=>(ledgers[note.id]?.versions || []).flatMap(v=>{
    if(['before-revision','source-snapshot','project-checkpoint'].includes(String(v.provenance?.kind)))return []
    const at=new Date(v.created)
    if(!Number.isFinite(at.getTime()))return []
    const pad=(n:number)=>String(n).padStart(2,'0')
    return [{key:note.id+'@'+v.id,day:at.getFullYear()+'-'+pad(at.getMonth()+1)+'-'+pad(at.getDate()),
      time:pad(at.getHours())+':'+pad(at.getMinutes()),project:note.folders.at(-1) || '笔记版本',
      title:note.title+' · V'+v.number, summary:v.title,kind:'保存版本' as const,note,version:v.id}]
  }))
}
export function resultHref(event:TimelineResult){
  const params=new URLSearchParams({view:'timeline'})
  if(event.version)params.set('version',event.version)
  if(event.heading)params.set('heading',event.heading)
  return '/note/'+encodeURIComponent(event.note.id)+'?'+params+(event.hash || '')
}
