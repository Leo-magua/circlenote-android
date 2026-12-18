import { parse, type DefaultTreeAdapterTypes } from 'parse5'
import { findNodeAtLocation, parseTree, type Node as JsonNode } from 'jsonc-parser'

type Segment = {from:number; to:number; text:string; json:boolean}
export interface ProjectHit { part:number; start:number; end:number; text:string }
export interface ProjectView {preview:string; segments:Segment[]; markdown?:Segment}
const escapeText = (text:string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const quoteJson = (text:string) => JSON.stringify(text).slice(1,-1).replaceAll('<','\\u003c')
const projectStyle = '<style>body{margin:0;background:#fcfaf6;color:#203a37;font:15px/1.8 system-ui,sans-serif;overflow-wrap:anywhere}main{margin:auto;max-width:780px;padding:18px clamp(14px,4vw,36px) 60px}h1{font-size:26px;line-height:1.3;margin:0 0 12px}h2{font-size:19px;margin:28px 0 12px;border-bottom:1px solid #dce4df;padding-bottom:7px;scroll-margin-top:56px}h3{font-size:16px;margin:19px 0 9px;color:#125e56}p{margin:9px 0}a{color:#096d61;text-decoration:none}nav{display:flex;gap:20px;position:sticky;top:0;z-index:2;overflow:auto;background:#fcfaf6;border-bottom:1px solid #d8e4de;padding:10px 0;white-space:nowrap;font-size:13px;font-weight:600}header{background:linear-gradient(120deg,#e8f6f1,#d9eeec);padding:20px;border-radius:16px}header p:last-child{color:#50736c;font-size:12px;margin:0}section{border:1px solid #dde5e0;border-radius:12px;padding:0 15px 9px;margin:12px 0;background:white}small{color:#597871}span{white-space:pre-wrap}</style>'

// Translate decoded UTF-16 offsets into raw JSON string positions, retaining all
// untouched escapes, whitespace, keys and scripts from the original document.
function jsonOffsets(source:string, field:Segment) {
  const offsets = [field.from]
  for (let i=field.from;i<field.to;) {
    i += source[i] === '\\' ? (source[i+1]==='u'?6:2) : 1
    offsets.push(i)
  }
  if (offsets.length !== field.text.length+1) throw new Error('无法定位正文。')
  return offsets
}

function projectBody(html:string, start:number, end:number): ProjectView | undefined {
  const raw = html.slice(start,end)
  let data
  try { data = JSON.parse(raw) } catch { return }
  if (typeof data?.md !== 'string') return
  const tree = parseTree(raw)
  if (!tree) return
  function field(node?:JsonNode):Segment|undefined {
    return node?.type==='string' ? {from:start+node.offset+1,to:start+node.offset+node.length-1,text:node.value,json:true} : undefined
  }
  const markdown = field(findNodeAtLocation(tree,['md']))
  if (!markdown || markdown.text !== data.md) return
  const offsets = jsonOffsets(html,markdown)
  const segments:Segment[]=[]
  const span=(item:Segment) => '<span data-cn-part="'+(segments.push(item)-1)+'">'+escapeText(item.text)+'</span>'
  const text=(a:number,b:number) => b<=a?'':span({text:markdown.text.slice(a,b),from:offsets[a],to:offsets[b],json:true})
  function lineMarkup(line:string,at:number) {
    let prev=0,body=''
    for (const link of line.matchAll(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g)) {
      body+=text(at+prev,at+link.index)+'<a href="'+escapeText(link[2])+'">'+text(at+link.index+1,at+link.index+1+link[1].length)+'</a>'
      prev=link.index+link[0].length
    }
    return body+text(at+prev,at+line.length)
  }
  const nav:string[]=[]
  let body='<header>', intro=true, card=false
  for (const match of markdown.text.matchAll(/^([^\r\n]+)\r?$/gm)) {
    const rawLine=match[1]
    const prefix=rawLine.match(/^(#{1,3} |- )/)?.[0]??''
    const line=rawLine.slice(prefix.length)
    const tag=prefix.startsWith('#')?'h'+(prefix.length-1):'p'
    let anchor=''
    if (tag==='h2'||tag==='h3') {
      if (intro) {body+='</header><!--nav-->';intro=false}
      if (card) {body+='</section>';card=false}
      if (tag==='h3') {body+='<section>';card=true}
      if (tag==='h2' && !/^\d{4}-/.test(line)) {
        const id='section-'+nav.length
        nav.push('<a href="#'+id+'">'+escapeText(line)+'</a>')
        anchor=' id="'+id+'"'
      }
    }
    body+='<'+tag+anchor+'>'+(prefix==='- '?'• ':'')+lineMarkup(line,match.index+prefix.length)+'</'+tag+'>'
  }
  if (intro) body+='</header><!--nav-->'
  if (card) body+='</section>'
  if (Array.isArray(data.rows) && data.rows.length) {
    nav.push('<a href="#cases">验收记录</a>')
    body+='<h2 id="cases">验收记录 · '+data.rows.length+'</h2>'
    const fields = ['id','title','entry_mode','direction','category','op_label','query','expected']
    data.rows.forEach((row:Record<string,unknown>,i:number)=>{
      if (!row) return
      const parts=fields.map(k=>field(findNodeAtLocation(tree,['rows',i,k]))).map(it=>it?span(it):'')
      body+='<section><h3>'+parts.slice(0,2).join(' · ')+'</h3><small>'+parts.slice(2,6).join(' / ')+'</small><p>'+parts[6]+'</p><p>预期　'+parts[7]+'</p></section>'
    })
  }
  const preview=projectStyle+'<main>'+body.replace('<!--nav-->',()=>'<nav>'+nav.join('')+'</nav>')+'</main>'
  return {preview,segments,markdown}
}

// Mark text nodes in the preview only. Never save DOM serialization or sandbox markup.
export function projectView(html:string): ProjectView {
  const tree=parse(html,{sourceCodeLocationInfo:true})
  const segments:Segment[]=[]
  const stack: DefaultTreeAdapterTypes.Node[] = [tree]
  while (stack.length) {
    const node=stack.pop()!
    if ('tagName' in node) {
      if (node.tagName==='script' && node.attrs.some(a=>a.name==='id'&&a.value==='source') &&
          node.attrs.some(a=>a.name==='type'&&a.value==='application/json')) {
        const loc=node.sourceCodeLocation
        if (loc?.startTag && loc.endTag) {
          const embedded=projectBody(html,loc.startTag.endOffset,loc.endTag.startOffset)
          if (embedded) return embedded
        }
      }
      if (['script','style','template','textarea','title','option','svg','noscript','iframe'].includes(node.tagName)) continue
    }
    if ('childNodes' in node) for (let i=node.childNodes.length-1;i>=0;i--) stack.push(node.childNodes[i])
    if (node.nodeName!=='#text'||!('value' in node)||!node.value.trim()||!node.sourceCodeLocation) continue
    const {startOffset:from,endOffset:to}=node.sourceCodeLocation
    if (!html.slice(from,to).includes('<')) segments.push({from,to,text:node.value,json:false})
  }
  const output:string[]=[]
  let last=0
  segments.sort((a,b)=>a.from-b.from).forEach(({from,to},index)=>{
    if (from<last) return
    output.push(html.slice(last,from),'<span data-cn-part="'+index+'">',html.slice(from,to),'</span>')
    last=to
  })
  return {preview:output.join('')+html.slice(last),segments}
}

export function replaceMarkdown(html:string,md:string) {
  const field=projectView(html).markdown
  if (!field) throw new Error('项目正文不存在。')
  return html.slice(0,field.from)+quoteJson(md)+html.slice(field.to)
}

export function applyProjectEdits(html:string,hits:ProjectHit[],values:string[]) {
  if (!hits.length || hits.length!==values.length) throw new Error('请重新圈选正文。')
  const view=projectView(html)
  const groups=new Map<number,number[]>()
  hits.forEach((hit,i)=>{
    const seg=view.segments[hit.part]
    if (!seg || hit.start<0 || hit.end<=hit.start || hit.end>seg.text.length || seg.text.slice(hit.start,hit.end)!==hit.text) {
      throw new Error('原文已变化，请重新圈选。')
    }
    groups.set(hit.part,[...(groups.get(hit.part)??[]),i])
  })
  const edits:{from:number;to:number;value:string}[]=[]
  for (const [part,indices] of groups) {
    const seg=view.segments[part]
    const offsets=seg.json?jsonOffsets(html,seg):null
    let next=seg.text, limit=next.length
    for(const i of indices.sort((a,b)=>hits[b].start-hits[a].start)){
      const {start,end,text}=hits[i]
      if(end>limit)throw new Error('选区重叠，请重新圈选。')
      limit=start
      if(values[i]===text)continue
      if(offsets) edits.push({from:offsets[start],to:offsets[end],value:quoteJson(values[i])})
      else next=next.slice(0,start)+values[i]+next.slice(end)
    }
    if(!offsets && next!==seg.text)edits.push({...seg,value:escapeText(next)})
  }
  let out=html
  for(const edit of edits.sort((a,b)=>b.from-a.from))out=out.slice(0,edit.from)+edit.value+out.slice(edit.to)
  return out
}

// The standalone dashboard also reads these section headings as keys.
export function checkProjectForPublish(original:string, html:string) {
  if (!html.trim()) throw new Error('不能提交空文件。')
  if (!original.includes('id="source"') || !projectView(original).markdown) return
  const md=projectView(html).markdown?.text
  if(!md) throw new Error('项目正文缺失或 JSON 格式有误，请检查 HTML 源码。')
  if(!original.includes("split('进行中')") || !original.includes("map['项目资料']"))return
  const [intro,...sections]=md.trim().replaceAll('\r','').split(/\n## /)
  const body=(key:string)=>sections.find(s=>s.startsWith(key+'\n'))?.slice(key.length+1).trim()
  const tasks=body('进行中')?.split(/^### /m).slice(1)
  if(!intro.startsWith('# ')||intro.split(/\n\n+/).length<3||!body('项目范围')||!body('验收与实测')||
    !sections.some(s=>/^\d{4}-\d\d-\d\d/.test(s))||!tasks?.length||tasks.some(task=>!/\n\n+下一步：/.test(task)))
    throw new Error('为保留独立页面，请检查项目标题、栏目名和每项任务的「下一步：」。')
  const links=body('项目资料')
  if(!links||links.split('\n').some(line=>line.trim()&&!/^- .+? · \[.+?\]\(https:\/\/[^\s)]+\) — .+$/.test(line)))
    throw new Error('项目资料的链接格式已变化，请核对后再提交。')
}
