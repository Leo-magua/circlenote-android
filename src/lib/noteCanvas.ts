import type { Point } from '../types'

export interface NoteCamera { scale:number; x:number; y:number }
export const initialNoteCamera:NoteCamera={scale:1,x:0,y:0}
export const noteScaleLimits={min:.5,max:3}
/** Zoom around the previous finger midpoint, then carry it to the new midpoint. */
export function moveNoteCamera(camera:NoteCamera,from:Point,to:Point,ratio:number):NoteCamera {
  const scale=Math.max(noteScaleLimits.min,Math.min(noteScaleLimits.max,camera.scale*ratio))
  const factor=scale/camera.scale
  return {scale,x:to.x-(from.x-camera.x)*factor,y:to.y-(from.y-camera.y)*factor}
}
/** Keep enough paper visible to recover it, while allowing free movement at 100%. */
export function boundNoteCamera(camera:NoteCamera,width:number,height:number):NoteCamera {
  const keepX=Math.min(80,width*camera.scale/2,width/2),keepY=Math.min(80,height*camera.scale/2,height/2)
  return {...camera,x:Math.max(keepX-width*camera.scale,Math.min(width-keepX,camera.x)),y:Math.max(keepY-height*camera.scale,Math.min(height-keepY,camera.y))}
}
export function notePointToScreen(point:Point,camera:NoteCamera,scroll:Point):Point {
  return {x:(point.x-scroll.x)*camera.scale+camera.x,y:(point.y-scroll.y)*camera.scale+camera.y}
}
export function screenPointToNote(point:Point,camera:NoteCamera,scroll:Point):Point {
  return {x:(point.x-camera.x)/camera.scale+scroll.x,y:(point.y-camera.y)/camera.scale+scroll.y}
}

/** Non-passive listeners also run in the script-disabled HTML frame via the parent. */
export function bindNoteCanvas(root:HTMLElement,options:{read:()=>NoteCamera;write:(camera:NoteCamera)=>void;bounds:()=>{width:number;height:number};point:(point:Point)=>Point}) {
  const doc=root.ownerDocument
  const oldTouch=root.style.touchAction
  root.style.touchAction='pan-x pan-y'
  let previous:{ids:number[];center:Point;distance:number}|null=null,claimed=false
  const measure=(touches:TouchList)=>{
    const pair=Array.from(touches).sort((a,b)=>a.identifier-b.identifier),a=options.point({x:pair[0].clientX,y:pair[0].clientY}),b=options.point({x:pair[1].clientX,y:pair[1].clientY})
    return {ids:pair.map(t=>t.identifier),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))}
  }
  function start(event:TouchEvent) {
    if(event.touches.length<2)return
    claimed=true
    if(event.cancelable)event.preventDefault()
    previous=event.touches.length===2?measure(event.touches):null
  }
  function move(event:TouchEvent) {
    if(!claimed)return
    if(event.cancelable)event.preventDefault()
    if(event.touches.length!==2){previous=null;return}
    const next=measure(event.touches)
    if(previous&&previous.ids.every((id,index)=>id===next.ids[index])){
      const bounds=options.bounds()
      options.write(boundNoteCamera(moveNoteCamera(options.read(),previous.center,next.center,next.distance/previous.distance),bounds.width,bounds.height))
    }
    previous=next
  }
  function end(event:TouchEvent){previous=null;if(event.touches.length===0)claimed=false}
  function wheel(event:WheelEvent){
    if(!event.ctrlKey&&!event.metaKey)return
    event.preventDefault()
    const point=options.point({x:event.clientX,y:event.clientY}),bounds=options.bounds()
    options.write(boundNoteCamera(moveNoteCamera(options.read(),point,point,Math.exp(-event.deltaY*.01)),bounds.width,bounds.height))
  }
  root.addEventListener('touchstart',start,{passive:false})
  doc.addEventListener('touchmove',move,{passive:false});doc.addEventListener('touchend',end);doc.addEventListener('touchcancel',end)
  root.addEventListener('wheel',wheel,{passive:false})
  return ()=>{root.style.touchAction=oldTouch;root.removeEventListener('touchstart',start);doc.removeEventListener('touchmove',move);doc.removeEventListener('touchend',end);doc.removeEventListener('touchcancel',end);root.removeEventListener('wheel',wheel)}
}
