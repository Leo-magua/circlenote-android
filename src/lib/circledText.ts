import {pointInPolygon} from './circleGeometry'
import type {Point} from '../types'

/** Narrow hit text nodes to their selected glyphs, including wrapped paragraphs. */
export function circledSpans(node:Text,polygon:Point[]) {
  const text=node.textContent??'',range=node.ownerDocument.createRange()
  const bounds={left:Math.min(...polygon.map(p=>p.x)),right:Math.max(...polygon.map(p=>p.x)),top:Math.min(...polygon.map(p=>p.y)),bottom:Math.max(...polygon.map(p=>p.y))}
  const offsets=[0]
  for(const character of text)offsets.push(offsets.at(-1)!+character.length)
  const spans:{start:number;end:number}[]=[]
  const visit=(start:number,end:number)=>{
    range.setStart(node,offsets[start]);range.setEnd(node,offsets[end])
    const rects=Array.from(range.getClientRects()).filter(r=>r.width>0&&r.height>0&&r.left<=bounds.right&&r.right>=bounds.left&&r.top<=bounds.bottom&&r.bottom>=bounds.top)
    if(!rects.length)return
    if(end-start>1){const middle=Math.floor((start+end)/2);visit(start,middle);visit(middle,end);return}
    if(!rects.some(r=>[.1,.3,.5,.7,.9].some(t=>pointInPolygon({x:r.left+r.width*t,y:r.top+r.height/2},polygon))))return
    const previous=spans.at(-1)
    if(previous?.end===offsets[start])previous.end=offsets[end]
    else spans.push({start:offsets[start],end:offsets[end]})
  }
  if(offsets.length>1)visit(0,offsets.length-1)
  return spans.map(({start,end})=>{
    const raw=text.slice(start,end),trimmed=raw.trim()
    const offset=start+raw.length-raw.trimStart().length
    return {start:offset,end:offset+trimmed.length,text:trimmed}
  }).filter(span=>span.text)
}

export function circledText(node:Text,polygon:Point[]):string[] {
  return circledSpans(node,polygon).map(span=>span.text)
}
