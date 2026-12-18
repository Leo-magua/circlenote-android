import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { DIRECTORY_WIDTH_KEY, defaultDirectoryWidths, directoryBounds, fitDirectoryWidth, readDirectoryWidths } from '../lib/directoryWidth'

export function useDirectoryWidth(host:RefObject<HTMLDivElement|null>,expanded:boolean) {
  const [preferred,setPreferred]=useState(()=>readDirectoryWidths(localStorage))
  const [available,setAvailable]=useState(()=>window.innerWidth)
  const [resizing,setResizing]=useState(false)
  const mode=expanded?'expanded':'drawer'
  const latest=useRef(preferred)
  useEffect(()=>{
    if(!host.current)return
    const observer=new ResizeObserver(entries=>setAvailable(entries[0].contentRect.width))
    observer.observe(host.current)
    return()=>observer.disconnect()
  },[host])
  function change(value:number,persist=false) {
    const next={...latest.current,[mode]:fitDirectoryWidth(value,available,expanded)}
    latest.current=next;setPreferred(next)
    if(persist)try{localStorage.setItem(DIRECTORY_WIDTH_KEY,JSON.stringify(next))}catch{ /* Width is still applied in this session. */ }
  }
  function finish() {setResizing(false);change(latest.current[mode],true)}
  return {width:fitDirectoryWidth(preferred[mode],available,expanded),bounds:directoryBounds(available,expanded),resizing,setResizing,change,finish,reset:()=>change(defaultDirectoryWidths[mode],true)}
}
