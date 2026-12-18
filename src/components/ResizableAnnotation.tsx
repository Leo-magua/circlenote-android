import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { Point } from '../types'
import type { PanelAction, PanelRect } from '../lib/chatPanelLayout'
import type { NoteAnnotation } from '../lib/noteAnnotations'
import { annotationViewport } from '../lib/noteAnnotations'
import { resizeAnnotation } from '../lib/annotationSize'
import { GripHorizontal, StickyNote } from 'lucide-react'
import NoteCard from './NoteCard'

const edges:{action:PanelAction;name:string}[]=[{action:'n',name:'顶部'},{action:'ne',name:'右上角'},{action:'e',name:'右侧'},{action:'se',name:'右下角'},{action:'s',name:'底部'},{action:'sw',name:'左下角'},{action:'w',name:'左侧'},{action:'nw',name:'左上角'}]
interface Props {onEditQuote?:()=>void;onRevise?:(id:string)=>void;annotation:NoteAnnotation;view:{x:number;y:number;width:number;height:number};cursor:{id:string;pos:number|null}|null;onChange:(id:string,text:string,pos:number|null)=>void;onFocus:(id:string,pos:number|null)=>void;onTap:(id:string)=>void;onRemove:(id:string)=>void;onCollapse:(id:string,collapsed:boolean)=>void;onResize:(id:string,size:{width:number;height:number},anchor:Point)=>void}
export default function ResizableAnnotation({annotation:a,onEditQuote,onRevise,view,cursor,onChange,onFocus,onTap,onRemove,onCollapse,onResize}:Props) {
  const drag=useRef<{id:number;edge:PanelAction;x:number;y:number;rect:PanelRect;next:PanelRect}|null>(null),[live,setLive]=useState<PanelRect|null>(null)
  const position=annotationViewport(a.anchor!,view,view,cursor?.id===a.id||!!live,a.size)
  const rect=live??{x:position.x,y:position.y,width:position.width,height:position.height}
  if(!position.visible)return null
  function start(event:PointerEvent<HTMLElement>,edge:PanelAction) {
    if(drag.current||!event.isPrimary||event.button!==0)return
    event.preventDefault();event.stopPropagation();onTap(a.id);event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId)
    drag.current={id:event.pointerId,edge,x:event.clientX,y:event.clientY,rect,next:rect};setLive(rect)
  }
  function move(event:PointerEvent<HTMLElement>) {
    const gesture=drag.current
    if(!gesture||event.pointerId!==gesture.id)return
    event.preventDefault();gesture.next=resizeAnnotation(gesture.rect,gesture.edge,event.clientX-gesture.x,event.clientY-gesture.y,view);setLive(gesture.next)
  }
  function finish(event:PointerEvent<HTMLElement>,cancel=false) {
    const gesture=drag.current
    if(!gesture||gesture.id!==event.pointerId)return
    drag.current=null
    if(!cancel)onResize(a.id,{width:gesture.next.width,height:gesture.next.height},{x:gesture.next.x+view.x,y:gesture.next.y+view.y})
    setLive(null)
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
  }
  function keyboard(event:React.KeyboardEvent<HTMLElement>,action:PanelAction) {
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return
    event.preventDefault();const step=event.shiftKey?20:5,next=resizeAnnotation(rect,action,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0,view)
    onResize(a.id,{width:next.width,height:next.height},{x:next.x+view.x,y:next.y+view.y})
  }
  const moveHandle=<button type="button" className="annotation-move-handle" aria-label="移动批注窗口" title="拖动标题栏移动；方向键微调，Shift 加快" onPointerDown={event=>start(event,'move')} onPointerMove={move} onPointerUp={event=>finish(event)} onPointerCancel={event=>finish(event,true)} onLostPointerCapture={event=>finish(event,true)} onKeyDown={event=>keyboard(event,'move')}><GripHorizontal size={14}/><span>{a.quote||'批注'}</span></button>
  return <>{live&&<div className="annotation-resize-shield" aria-hidden="true"/>}<div className={`note-anchor real-annotation-anchor ${a.collapsed?'note-anchor-collapsed':'resizable-annotation'}`} style={{left:rect.x,top:rect.y,width:a.collapsed?undefined:rect.width,height:a.collapsed?undefined:rect.height}}>
    {a.collapsed?<button type="button" className="note-mini" aria-label="展开批注" title={a.quote} onClick={()=>{onTap(a.id);onCollapse(a.id,false)}}><StickyNote size={14}/></button>:<>
      <NoteCard onEditQuote={onEditQuote} onRevise={onRevise} moveHandle={moveHandle} note={{id:a.id,blockId:'',blockExcerpt:a.quote,mark:a.mark??[],text:a.text,collapsed:false,fresh:false,time:a.created,anchor:a.anchor!}} active={cursor?.id===a.id} cursorPos={cursor?.id===a.id?cursor.pos:null} onChange={onChange} onFocus={onFocus} onTap={onTap} onDelete={onRemove} onCollapse={id=>onCollapse(id,true)}/>
      {edges.map(edge=><button key={edge.action} className={`chat-resize-handle chat-resize-${edge.action} annotation-resize-handle`} aria-label={`调整批注${edge.name}尺寸`} title="拖动调整批注尺寸" onPointerDown={event=>start(event,edge.action)} onPointerMove={move} onPointerUp={event=>finish(event)} onPointerCancel={event=>finish(event,true)} onLostPointerCapture={event=>finish(event,true)} onKeyDown={event=>keyboard(event,edge.action)}>{edge.action==='se'&&<span aria-hidden="true"/>}</button>)}
    </>}
  </div></>
}
