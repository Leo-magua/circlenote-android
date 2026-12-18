import {useEffect,useRef,useState} from 'react'
import type {RefObject} from 'react'
import {StickyNote} from 'lucide-react'
import ResizableAnnotation from './ResizableAnnotation'
import type {NoteAnnotation} from '../lib/noteAnnotations'
import type {Point} from '../types'
import {findQuoteRange,markCenter,annotationCardAnchor,rectsCenter} from '../lib/annotationPin'
import {notePointToScreen,screenPointToNote} from '../lib/noteCanvas'
import type {NoteCamera} from '../lib/noteCanvas'
import {circledText} from '../lib/circledText'
interface Props {
  onEditQuote?:(a:NoteAnnotation)=>void
  onRevise?:(id:string)=>void
  camera:RefObject<NoteCamera>
  annotations:NoteAnnotation[];host:RefObject<HTMLDivElement|null>;selected:string|null;cursor:{id:string;pos:number}|null
  onChange:(id:string,text:string,pos:number|null)=>void;onFocus:(id:string,pos:number|null)=>void
  onTap:(id:string)=>void;onRemove:(id:string)=>void;onCollapse:(id:string,collapsed:boolean)=>void;onResize:(id:string,size:{width:number;height:number},anchor:Point,cardOffset:Point)=>void
}
export default function RealAnnotations({annotations,onEditQuote,onRevise,host,camera,selected,cursor,onChange,onFocus,onTap,onRemove,onCollapse,onResize}:Props){
  const layer=useRef<HTMLDivElement>(null),[view,setView]=useState({width:0,height:0,x:0,y:0}),[pins,setPins]=useState<Record<string,Point>>({})
  const located=useRef(new Map<string,{body:HTMLElement;signature:string;range:Range|null}>())
  const focusScroll=useRef<{id:string;y:number}|null>(null)
  const onFocusRef=useRef(onFocus)
  useEffect(()=>{onFocusRef.current=onFocus},[onFocus])
  const handleFocus=(id:string,pos:number|null)=>{
    const container=host.current,frame=container?.querySelector('iframe')
    focusScroll.current=pos===null?null:{id,y:frame?.contentWindow?.scrollY??container?.scrollTop??0}
    onFocus(id,pos)
  }
  useEffect(()=>{
    const container=host.current,overlay=layer.current;if(!container||!overlay)return
    let frame:HTMLIFrameElement|null=null,frameWindow:Window|null=null,body:HTMLElement|null=null,request=0,live=true
    let ranges=new Map<string,Range|null>()
    const read=()=>{
      request=0
      const scroll={x:frameWindow?.scrollX??container.scrollLeft,y:frameWindow?.scrollY??container.scrollTop},next={width:overlay.clientWidth,height:overlay.clientHeight,x:0,y:0}
      setView(old=>JSON.stringify(old)===JSON.stringify(next)?old:next)
      const overlayRect=overlay.getBoundingClientRect(),frameRect=frame?.getBoundingClientRect(),offset=frameRect?{x:frameRect.left-overlayRect.left,y:frameRect.top-overlayRect.top}:{x:-overlayRect.left,y:-overlayRect.top}
      const nextPins:Record<string,Point>={}
      for(const annotation of annotations){
        const range=ranges.get(annotation.id),rects=range?Array.from(range.getClientRects()).filter(r=>r.width>0&&r.height>0):[]
        const center=rectsCenter(rects)
        const scale=frameRect?camera.current.scale:1
        nextPins[annotation.id]=center?{x:center.x*scale+offset.x,y:center.y*scale+offset.y}:notePointToScreen(markCenter(annotation),camera.current,scroll)
      }
      setPins(old=>JSON.stringify(old)===JSON.stringify(nextPins)?old:nextPins)
    }
    const schedule=()=>{if(live&&!request)request=requestAnimationFrame(read)}
    const onScroll=()=>{
      const focused=focusScroll.current
      if(focused){
        const y=frameWindow?.scrollY??container.scrollTop
        if(Math.abs(y-focused.y)>12){
          focusScroll.current=null
          if(overlay.contains(document.activeElement)&&document.activeElement instanceof HTMLElement)document.activeElement.blur()
          onFocusRef.current(focused.id,null)
        }
      }
      schedule()
    }
    const observer=new ResizeObserver(schedule);observer.observe(overlay)
    const attach=()=>{
      const next=container.querySelector('iframe')
      if(next!==frame){frame?.removeEventListener('load',attach);frameWindow?.removeEventListener('scroll',onScroll);frame=next;frame?.addEventListener('load',attach)}
      frameWindow?.removeEventListener('scroll',onScroll);frameWindow=frame?.contentWindow??null;frameWindow?.addEventListener('scroll',onScroll,{passive:true})
      const nextBody=frame?.contentDocument?.body??container.querySelector<HTMLElement>('article')
      if(body!==nextBody){if(body){observer.unobserve(body);body.removeEventListener('load',schedule,true)}body=nextBody;if(body){observer.observe(body);body.addEventListener('load',schedule,true);void body.ownerDocument.fonts?.ready.then(schedule)}}
      const overlayRect=overlay.getBoundingClientRect(),frameRect=frame?.getBoundingClientRect()
      const scroll={x:frameWindow?.scrollX??container.scrollLeft,y:frameWindow?.scrollY??container.scrollTop}
      const toNote=(point:Point)=>screenPointToNote(frameRect?{x:(frameRect.left-overlayRect.left)+point.x*camera.current.scale,y:(frameRect.top-overlayRect.top)+point.y*camera.current.scale}:{x:point.x-overlayRect.left,y:point.y-overlayRect.top},camera.current,scroll)
      const nextRanges=new Map<string,Range|null>()
      for(const a of annotations){
        if(!body){nextRanges.set(a.id,null);continue}
        const signature=JSON.stringify([a.quote,a.mark]),cached=located.current.get(a.id)
        if(cached?.body===body&&cached.signature===signature&&cached.range&&!cached.range.collapsed&&body.contains(cached.range.startContainer)){
          nextRanges.set(a.id,cached.range);continue
        }
        const near=a.mark?.length?{point:markCenter(a),toNote}:undefined
        let range=findQuoteRange(body,a.quote,near)
        // Old versions saved whole text nodes. Recover their actual circled glyphs
        // from the retained stroke, then let the live DOM Range follow reflow.
        if(range&&a.mark&&a.mark.length>=3){
          const polygon=a.mark.map(point=>{
            const screen=notePointToScreen(point,camera.current,scroll)
            return frameRect?{x:(screen.x-frameRect.left+overlayRect.left)/camera.current.scale,y:(screen.y-frameRect.top+overlayRect.top)/camera.current.scale}:{x:screen.x+overlayRect.left,y:screen.y+overlayRect.top}
          })
          const walker=body.ownerDocument.createTreeWalker(body,4),parts:string[]=[]
          let node=walker.nextNode()
          while(node){if(range.intersectsNode(node)&&node.parentElement&&!node.parentElement.closest('script,style,canvas,button,input,textarea,[hidden],[aria-hidden="true"]'))parts.push(...circledText(node as Text,polygon));node=walker.nextNode()}
          const quote=parts.join('\n')
          if(quote&&a.quote.replace(/\s/g,'').includes(quote.replace(/\s/g,'')))range=findQuoteRange(body,quote,near)??range
        }
        located.current.set(a.id,{body,signature,range});nextRanges.set(a.id,range)
      }
      for(const id of located.current.keys())if(!nextRanges.has(id))located.current.delete(id)
      ranges=nextRanges;schedule()
    }
    container.addEventListener('scroll',onScroll,{passive:true});container.addEventListener('note-canvas-change',schedule);window.addEventListener('resize',schedule)
    const mutation=new MutationObserver(attach);mutation.observe(container,{childList:true,subtree:true});attach()
    return()=>{live=false;container.removeEventListener('scroll',onScroll);container.removeEventListener('note-canvas-change',schedule);window.removeEventListener('resize',schedule);frame?.removeEventListener('load',attach);frameWindow?.removeEventListener('scroll',onScroll);body?.removeEventListener('load',schedule,true);observer.disconnect();mutation.disconnect();cancelAnimationFrame(request)}
  },[host,annotations,camera])
  return <div ref={layer} className="real-annotation-layer" aria-label="笔记批注">
    {view.width>0&&annotations.map(a=>{
      const pin=pins[a.id]??markCenter(a),x=pin.x-view.x,y=pin.y-view.y
      return <div key={a.id}>
        {a.collapsed&&y>=0&&y<=view.height&&<button type="button" className="annotation-pin" aria-label={`显示批注：${a.quote.slice(0,30)}`} aria-pressed={selected===a.id} title={a.quote} style={{left:Math.max(16,Math.min(x,view.width-16)),top:Math.max(16,Math.min(y,view.height-16))}} onClick={()=>{onTap(a.id);onCollapse(a.id,false)}}><StickyNote size={14}/></button>}
        {!a.collapsed&&<ResizableAnnotation onEditQuote={onEditQuote&&a.hits?.length ? ()=>onEditQuote(a) : undefined} onRevise={onRevise} annotation={{...a,anchor:annotationCardAnchor(a,pin,view)}} view={view} cursor={cursor} onChange={onChange} onFocus={handleFocus} onTap={onTap} onRemove={onRemove} onCollapse={onCollapse} onResize={(id,size,anchor)=>{
          const container=host.current,frame=container?.querySelector('iframe'),scroll={x:frame?.contentWindow?.scrollX??container?.scrollLeft??0,y:frame?.contentWindow?.scrollY??container?.scrollTop??0}
          onResize(id,size,screenPointToNote(anchor,camera.current,scroll),{x:anchor.x-pin.x,y:anchor.y-pin.y})
        }}/>}
      </div>
    })}
  </div>
}
