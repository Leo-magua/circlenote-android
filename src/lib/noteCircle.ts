import { selectionOutline } from './selectionPreferences'
import type { SelectionMode } from './selectionPreferences'
import type { ProjectHit } from './projectProjection'
import { circledSpans } from './circledText'
import type { Point } from '../types'
import type { NoteCircleSelection } from './noteAnnotations'
const interactive='button,input,textarea,select,a,canvas,[contenteditable="true"]'
const holdMs=450,moveTolerance=12
/** Bind inside either the Markdown article or the actual HTML document. */
export function bindNoteCircle(root:HTMLElement,armed:boolean,complete:(selection:NoteCircleSelection)=>void,clock:Pick<Window,'setTimeout'|'clearTimeout'>=window,stroke?:(points:Point[]|null)=>void,mode:SelectionMode='freehand') {
  // Delays belong to the app window; the HTML frame intentionally disables scripts.
  const doc=root.ownerDocument,view=doc.defaultView!
  const canvas=stroke?null:doc.createElement('canvas')
  if(canvas){canvas.setAttribute('aria-hidden','true');Object.assign(canvas.style,{position:'fixed',inset:'0',pointerEvents:'none',zIndex:'2147483647'});doc.body.append(canvas)}
  const style=doc.createElement('style')
  style.textContent=`.circlenote-circle-surface,.circlenote-circle-surface * {user-select:none!important;-webkit-user-select:none!important;-webkit-touch-callout:none!important;}
.circlenote-circle-surface :is(input,textarea,select,[contenteditable="true"],a,button) {user-select:text!important;-webkit-user-select:text!important;-webkit-touch-callout:default!important;}
.circlenote-circle-surface[data-circle-drawing] {cursor:crosshair;}`
  doc.head.append(style)
  const hadClass=root.classList.contains('circlenote-circle-surface')
  root.classList.add('circlenote-circle-surface')
  const oldTouch=root.style.getPropertyValue('touch-action'),oldPriority=root.style.getPropertyPriority('touch-action')
  if(armed)root.style.setProperty('touch-action','none','important')
  const ctx=canvas?.getContext('2d')
  let points:Point[]=[],timer=0,pointer:number|null=null,drawing=false,start:Point|null=null,transport:'touch'|'pointer'|null=null
  const isInteractive=(target:EventTarget|null)=>!!(target as Element|null)?.closest?.(interactive)
  function resize() {
    if(!canvas||!ctx)return
    const dpr=view.devicePixelRatio||1
    canvas.width=view.innerWidth*dpr;canvas.height=view.innerHeight*dpr
    canvas.style.width=`${view.innerWidth}px`;canvas.style.height=`${view.innerHeight}px`
    ctx.setTransform(dpr,0,0,dpr,0,0)
  }
  function clear() {
    clock.clearTimeout(timer);timer=0;drawing=false;pointer=null;start=null;transport=null;points=[]
    root.removeAttribute('data-circle-drawing');stroke?.(null);if(ctx&&canvas)ctx.clearRect(0,0,canvas.width,canvas.height)
  }
  function begin(id:number,point:Point,input:'touch'|'pointer') {
    pointer=id;start=point;transport=input
    const activate=()=>{
      timer=0;drawing=true;resize();points=start?[start]:[]
      root.setAttribute('data-circle-drawing','true');view.getSelection()?.removeAllRanges()
      // Show that holding succeeded before the user starts drawing.
      if(stroke)stroke(points.slice())
      else if(start&&ctx){ctx.beginPath();ctx.arc(start.x,start.y,10,0,Math.PI*2);ctx.strokeStyle='#f54001';ctx.lineWidth=2;ctx.stroke()}
    }
    if(armed)activate();else timer=clock.setTimeout(activate,holdMs)
  }
  function move(point:Point,event:Event) {
    if(!drawing){if(start&&Math.hypot(point.x-start.x,point.y-start.y)>moveTolerance)clear();return}
    if(event.cancelable)event.preventDefault()
    const last=points.at(-1)
    if(last&&Math.hypot(point.x-last.x,point.y-last.y)<2)return
    points.push(point)
    const outline=selectionOutline(points,mode)
    if(stroke){stroke(outline);return}
    if(!ctx||!canvas)return
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.beginPath();ctx.moveTo(outline[0].x,outline[0].y);outline.slice(1).forEach(p=>ctx.lineTo(p.x,p.y))
    ctx.strokeStyle='#f54001';ctx.lineWidth=3;ctx.lineJoin='round';ctx.lineCap='round';ctx.stroke()
  }
  function finish(cancelled=false) {
    const enough=points.length>=(mode==='freehand'?5:2)
    let poly=selectionOutline(points,mode);const wasDrawing=drawing;clear()
    if(!wasDrawing||cancelled||!enough)return
    const width=Math.max(...poly.map(p=>p.x))-Math.min(...poly.map(p=>p.x)),height=Math.max(...poly.map(p=>p.y))-Math.min(...poly.map(p=>p.y))
    if(width<15||height<15)return
    const area=Math.abs(poly.reduce((sum,p,i)=>{const next=poly[(i+1)%poly.length];return sum+p.x*next.y-next.x*p.y},0))/2
    if(armed&&mode==='freehand'&&area<width*height*.15){const x=Math.min(...poly.map(p=>p.x)),y=Math.min(...poly.map(p=>p.y));poly=[{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height},{x,y}]}
    const walker=doc.createTreeWalker(root,4),fragments:string[]=[],hits:ProjectHit[]=[]
    let node=walker.nextNode()
    while(node){
      if(node.textContent?.trim()&&!node.parentElement?.closest('script,style,canvas,button,input,textarea')){
        const part=node.parentElement?.dataset?.cnPart
        for(const span of circledSpans(node as Text,poly)){
          fragments.push(span.text)
          if(part && /^\d+$/.test(part) && node.parentElement?.childNodes.length===1) hits.push({part:Number(part),...span})
        }
      }
      node=walker.nextNode()
    }
    complete({quote:fragments.join('\n').slice(0,12000),points:poly,hits:hits.length && hits.length===fragments.length?hits:undefined})
  }
  function pointerDown(event:PointerEvent) {
    // Touch owns its lifecycle separately: native scrolling can cancel Pointer
    // Events even while a non-passive touchmove listener can retain the gesture.
    if(event.pointerType==='touch'||pointer!==null||isInteractive(event.target)||(event.pointerType==='mouse'&&event.button!==0))return
    if(armed)event.preventDefault()
    begin(event.pointerId,{x:event.clientX,y:event.clientY},'pointer')
  }
  function pointerMove(event:PointerEvent){if(transport==='pointer'&&pointer===event.pointerId)move({x:event.clientX,y:event.clientY},event)}
  function pointerFinish(event:PointerEvent){if(transport==='pointer'&&pointer===event.pointerId)finish(event.type==='pointercancel')}
  function touchStart(event:TouchEvent) {
    if(event.touches.length!==1){if(transport==='touch')clear();return}
    if(pointer!==null||isInteractive(event.target))return
    const touch=event.touches[0]
    if(armed&&event.cancelable)event.preventDefault()
    begin(touch.identifier,{x:touch.clientX,y:touch.clientY},'touch')
  }
  function touchMove(event:TouchEvent) {
    if(transport!=='touch')return
    if(event.touches.length!==1||!event.cancelable){clear();return}
    const touch=Array.from(event.touches).find(t=>t.identifier===pointer)
    if(touch)move({x:touch.clientX,y:touch.clientY},event)
  }
  function touchFinish(event:TouchEvent){if(transport==='touch'&&Array.from(event.changedTouches).some(t=>t.identifier===pointer))finish(event.type==='touchcancel')}
  // A second finger can land on the canvas margin outside the article.
  function multiTouch(event:TouchEvent){if(event.touches.length>1)clear()}
  function suppressSelection(event:Event){if(!isInteractive(event.target))event.preventDefault()}
  function contextMenu(event:Event){if(pointer!==null&&!isInteractive(event.target))event.preventDefault()}
  root.addEventListener('pointerdown',pointerDown);doc.addEventListener('pointermove',pointerMove,{passive:false})
  doc.addEventListener('pointerup',pointerFinish);doc.addEventListener('pointercancel',pointerFinish)
  root.addEventListener('touchstart',touchStart,{passive:false});doc.addEventListener('touchmove',touchMove,{passive:false})
  doc.addEventListener('touchstart',multiTouch)
  doc.addEventListener('touchend',touchFinish);doc.addEventListener('touchcancel',touchFinish)
  root.addEventListener('selectstart',suppressSelection);root.addEventListener('contextmenu',contextMenu)
  return ()=>{
    clear();canvas?.remove();style.remove();if(!hadClass)root.classList.remove('circlenote-circle-surface')
    if(armed){if(oldTouch)root.style.setProperty('touch-action',oldTouch,oldPriority);else root.style.removeProperty('touch-action')}
    root.removeEventListener('pointerdown',pointerDown);doc.removeEventListener('pointermove',pointerMove)
    doc.removeEventListener('pointerup',pointerFinish);doc.removeEventListener('pointercancel',pointerFinish)
    root.removeEventListener('touchstart',touchStart);doc.removeEventListener('touchmove',touchMove)
    doc.removeEventListener('touchstart',multiTouch)
    doc.removeEventListener('touchend',touchFinish);doc.removeEventListener('touchcancel',touchFinish)
    root.removeEventListener('selectstart',suppressSelection);root.removeEventListener('contextmenu',contextMenu)
  }
}
