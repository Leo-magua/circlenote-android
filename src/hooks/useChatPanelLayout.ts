import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { changePanel, defaultPanel, readPanel, reflowPanel, savePanel } from '../lib/chatPanelLayout'
import type { PanelAction, PanelBounds, PanelRect } from '../lib/chatPanelLayout'

type Gesture={id:number;x:number;y:number;start:PanelRect;action:PanelAction;element:HTMLElement}
export function useChatPanelLayout() {
  const ref=useRef<HTMLElement>(null),geometry=useRef<{rect:PanelRect;bounds:PanelBounds;compact:boolean}|undefined>(undefined),gesture=useRef<Gesture|null>(null)
  const [rect,setRect]=useState<PanelRect>(),[moving,setMoving]=useState(false)
  useEffect(()=>{
    const parent=ref.current?.parentElement
    if(!parent)return
    function measure() {
      const bounds={width:parent!.clientWidth,height:parent!.clientHeight}
      if(bounds.width<1||bounds.height<1)return
      // Layout modes follow the device viewport, not the remaining note column.
      const compact=window.innerWidth<600
      let saved
      try {saved=readPanel(localStorage,compact)}catch { /* Storage may be disabled. */ }
      const next=saved?reflowPanel(saved,bounds):defaultPanel(bounds)
      geometry.current={rect:next,bounds,compact};setRect(next)
      const active=gesture.current
      if(active){gesture.current=null;parent!.classList.remove('chat-panel-adjusting');setMoving(false);if(active.element.hasPointerCapture(active.id))active.element.releasePointerCapture(active.id)}
    }
    const observer=new ResizeObserver(measure);observer.observe(parent);window.addEventListener('resize',measure);measure()
    return ()=>{observer.disconnect();window.removeEventListener('resize',measure);parent.classList.remove('chat-panel-adjusting');gesture.current=null}
  },[])
  function persist(layout:typeof geometry.current|null) {
    const value=geometry.current
    if(!value)return
    try {savePanel(localStorage,value.compact,layout??null)}catch { /* Storage may be disabled. */ }
  }
  function update(next:PanelRect,persistLayout=false) {
    const value=geometry.current
    if(!value)return
    value.rect=next;setRect(next)
    if(persistLayout)persist(value)
  }
  function start(event:PointerEvent<HTMLElement>,action:PanelAction) {
    const value=geometry.current
    if(!value||gesture.current||!event.isPrimary||event.button!==0)return
    event.preventDefault();event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,start:value.rect,action,element:event.currentTarget}
    ref.current?.parentElement?.classList.add('chat-panel-adjusting');setMoving(true)
  }
  function move(event:PointerEvent<HTMLElement>) {
    const active=gesture.current,value=geometry.current
    if(!active||!value||active.id!==event.pointerId)return
    event.preventDefault();update(changePanel(active.start,active.action,event.clientX-active.x,event.clientY-active.y,value.bounds))
  }
  function finish(event:PointerEvent<HTMLElement>,cancel=false) {
    const active=gesture.current,value=geometry.current
    if(!active||!value||active.id!==event.pointerId)return
    gesture.current=null
    if(cancel)update(active.start)
    else persist(value)
    ref.current?.parentElement?.classList.remove('chat-panel-adjusting');setMoving(false)
    if(active.element.hasPointerCapture(active.id))active.element.releasePointerCapture(active.id)
  }
  function keyboard(event:KeyboardEvent<HTMLElement>,action:PanelAction) {
    const value=geometry.current,step=event.shiftKey?20:5
    if(!value||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return
    event.preventDefault();update(changePanel(value.rect,action,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0,value.bounds),true)
  }
  function reset() {
    const value=geometry.current
    if(!value)return
    update(defaultPanel(value.bounds));persist(null)
  }
  function handle(action:PanelAction) {
    return {onPointerDown:(e:PointerEvent<HTMLElement>)=>start(e,action),onPointerMove:move,onPointerUp:(e:PointerEvent<HTMLElement>)=>finish(e),onPointerCancel:(e:PointerEvent<HTMLElement>)=>finish(e,true),onLostPointerCapture:(e:PointerEvent<HTMLElement>)=>finish(e),onKeyDown:(e:KeyboardEvent<HTMLElement>)=>keyboard(e,action)}
  }
  return {ref,rect,moving,handle,reset}
}
