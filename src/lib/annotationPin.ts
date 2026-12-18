import type {Point} from '../types'
import type {NoteAnnotation} from './noteAnnotations'
export function markCenter(annotation:NoteAnnotation):Point {
  const points=annotation.mark
  if(!points?.length)return annotation.anchor??{x:20,y:20}
  return {x:(Math.min(...points.map(p=>p.x))+Math.max(...points.map(p=>p.x)))/2,y:(Math.min(...points.map(p=>p.y))+Math.max(...points.map(p=>p.y)))/2}
}
/** Text offsets ignore layout whitespace but preserve DOM UTF-16 offsets. */
export function quoteOffsets(text:string,quote:string,from=0):{start:number;end:number}|null {
  const wanted=quote.replace(/\s/g,'');if(!wanted)return null
  let normalized='';const offsets:number[]=[]
  for(let i=0;i<text.length;i++)if(!/\s/.test(text[i])){normalized+=text[i];offsets.push(i)}
  const index=normalized.indexOf(wanted,from);return index<0?null:{start:offsets[index],end:offsets[index+wanted.length-1]+1}
}
export function pinShift(annotation:NoteAnnotation,pin:Point):Point {const old=markCenter(annotation);return {x:pin.x-old.x,y:pin.y-old.y}}
export function shiftedAnchor(anchor:Point,shift:Point,inverse=false):Point {const sign=inverse?-1:1;return {x:anchor.x+sign*shift.x,y:anchor.y+sign*shift.y}}
export function rectsCenter(rects:Pick<DOMRect,'left'|'top'|'width'|'height'>[]):Point|null {
  const visible=rects.filter(r=>r.width>0&&r.height>0)
  if(!visible.length)return null
  return {x:(Math.min(...visible.map(r=>r.left))+Math.max(...visible.map(r=>r.left+r.width)))/2,y:(Math.min(...visible.map(r=>r.top))+Math.max(...visible.map(r=>r.top+r.height)))/2}
}
export function findQuoteRange(root:HTMLElement,quote:string,near?:{point:Point;toNote:(point:Point)=>Point}):Range|null {
  const nodes:Text[]=[],walker=root.ownerDocument.createTreeWalker(root,4)
  let node=walker.nextNode(),text=''
  while(node){if(node.parentElement&&!node.parentElement.closest('script,style,canvas,button,input,textarea,[hidden],[aria-hidden="true"]')){nodes.push(node as Text);text+=node.textContent??''}node=walker.nextNode()}
  let from=0,best:Range|null=null,distance=Infinity
  const offsets:number[]=[];let normalized=''
  for(let i=0;i<text.length;i++)if(!/\s/.test(text[i])){normalized+=text[i];offsets.push(i)}
  const wanted=quote.replace(/\s/g,'')
  if(!wanted)return null
  while(from<normalized.length){
    const index=normalized.indexOf(wanted,from);if(index<0)break
    const match={start:offsets[index],end:offsets[index+wanted.length-1]+1}
    const range=root.ownerDocument.createRange();let offset=0,started=false
    for(const node of nodes){const end=offset+node.length;if(!started&&match.start<end){range.setStart(node,match.start-offset);started=true}if(started&&match.end<=end){range.setEnd(node,match.end-offset);break}offset=end}
    if(!near)return range
    const center=rectsCenter(Array.from(range.getClientRects())),point=center?near.toNote(center):null
    const next=point?Math.hypot(point.x-near.point.x,point.y-near.point.y):Infinity
    if(!best||next<distance){best=range;distance=next}
    from=index+1
  }
  return best
}

/** Legacy absolute anchors can be far from reflowed quotes. New placements start beside the pin. */
export function annotationCardAnchor(annotation:NoteAnnotation,pin:Point,view:{x:number;y:number;width:number;height:number}):Point {
  if(annotation.cardOffset)return {x:pin.x+annotation.cardOffset.x,y:pin.y+annotation.cardOffset.y}
  const width=Math.min(annotation.size?.width??238,Math.max(1,view.width-16)),height=Math.min(annotation.size?.height??132,Math.max(1,view.height-16))
  const x=pin.x-view.x,y=pin.y-view.y
  const left=x+18+width<=view.width-8?x+18:x-width-18
  const top=y+18+height<=view.height-8?y+18:y-height-18
  // Off-screen quotes must not cause every expanded card to pile up at the viewport edge.
  return {x:Math.max(8,Math.min(left,view.width-width-8))+view.x,y:(y>=0&&y<=view.height?Math.max(8,Math.min(top,view.height-height-8)):y+18)+view.y}
}
