import { useCallback, useEffect, useRef, useState } from 'react'
import { bindNoteCanvas, boundNoteCamera, initialNoteCamera } from '../lib/noteCanvas'
import type { NoteCamera } from '../lib/noteCanvas'

export function useNoteCanvas(active:boolean) {
  const host=useRef<HTMLDivElement>(null)
  const camera=useRef<NoteCamera>(initialNoteCamera),[display,setDisplay]=useState(initialNoteCamera)
  const write=useCallback((next:NoteCamera)=>{
    camera.current=next
    const element=host.current
    if(element){element.style.transform=`translate(${next.x}px, ${next.y}px) scale(${next.scale})`;element.dispatchEvent(new Event('note-canvas-change'))}
    setDisplay(next)
  },[host])
  useEffect(()=>{
    const container=host.current,viewport=container?.parentElement
    if(!container||!viewport||!active)return
    let frame:HTMLIFrameElement|null=null,body:HTMLElement|null=null,dispose=()=>{}
    const bounds=()=>({width:viewport.clientWidth,height:viewport.clientHeight})
    const outerDispose=bindNoteCanvas(viewport,{read:()=>camera.current,write,bounds,point:point=>{
      const origin=viewport.getBoundingClientRect();return {x:point.x-origin.left,y:point.y-origin.top}
    }})
    const attach=()=>{
      const next=container.querySelector('iframe')
      if(next!==frame){frame?.removeEventListener('load',attach);frame=next;frame?.addEventListener('load',attach)}
      const root=frame?.contentDocument?.documentElement??null
      if(body===root)return
      dispose();body=root
      if(!root){dispose=()=>{};return}
      dispose=bindNoteCanvas(root,{read:()=>camera.current,write,bounds,point:point=>{
        const origin=viewport.getBoundingClientRect(),rect=frame?.getBoundingClientRect()
        return rect?{x:rect.left-origin.left+point.x*camera.current.scale,y:rect.top-origin.top+point.y*camera.current.scale}:{x:point.x-origin.left,y:point.y-origin.top}
      }})
    }
    const mutation=new MutationObserver(attach);mutation.observe(container,{subtree:true,childList:true});attach()
    const resize=new ResizeObserver(()=>{const size=bounds();write(boundNoteCamera(camera.current,size.width,size.height))});resize.observe(viewport)
    return ()=>{outerDispose();dispose();mutation.disconnect();resize.disconnect();frame?.removeEventListener('load',attach)}
  },[host,active,write])
  return {host,camera,display,reset:()=>write(initialNoteCamera)}
}
