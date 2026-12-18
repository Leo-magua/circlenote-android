import { useEffect, useRef, useState } from 'react'
import { Check, Mic, Sparkles, X } from 'lucide-react'
import type { VoiceDir } from '../types'
import { voiceGesture } from '../lib/voiceDraft'

interface VoiceButtonProps {
  listening:boolean
  disabled?:boolean
  demoMode?:boolean
  legacyDemo?:boolean
  hasDraft?:boolean
  upSendsChat?:boolean
  chatMode?:boolean
  onPrepare?:()=>void
  onConfirm?:()=>void
  onStart:()=>void
  onStop:()=>void
  onCancel:()=>void
  onDir:(dir:VoiceDir)=>void
}
const HOLD_START_MS=280

export default function VoiceButton({listening,disabled=false,demoMode=false,legacyDemo=false,hasDraft=false,upSendsChat=false,chatMode=false,onPrepare,onConfirm,onStart,onStop,onCancel,onDir}:VoiceButtonProps) {
  const [held,setHeld]=useState(false),[dir,setDir]=useState<VoiceDir>(null)
  const press=useRef<{id:number;x:number;y:number;active:boolean;dir:VoiceDir}|null>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
  function clearTimer(){if(timer.current!==null)clearTimeout(timer.current);timer.current=null}
  useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current)},[])
  function down(event:React.PointerEvent<HTMLButtonElement>){
    if(disabled||press.current||event.button!==0)return
    event.preventDefault();onPrepare?.()
    press.current={id:event.pointerId,x:event.clientX,y:event.clientY,active:false,dir:null}
    event.currentTarget.setPointerCapture(event.pointerId)
    timer.current=setTimeout(()=>{
      timer.current=null
      if(!press.current)return
      press.current.active=true;setHeld(true);onStart()
    },HOLD_START_MS)
  }
  function move(event:React.PointerEvent){
    const current=press.current
    if(!current||event.pointerId!==current.id)return
    const dx=event.clientX-current.x,dy=event.clientY-current.y
    if(legacyDemo){
      const ax=Math.abs(dx),ay=Math.abs(dy)
      current.dir=dx<-28&&dy<-28&&Math.abs(ax-ay)<22?'cancel':dy<-24&&ay>ax?'up':dx<-24?'left':null
    }else current.dir=voiceGesture(dx,dy)
    setDir(current.dir)
  }
  function finish(event:React.PointerEvent,cancelled=false){
    const current=press.current
    if(!current||current.id!==event.pointerId)return
    clearTimer();press.current=null;setHeld(false);setDir(null)
    if(current.active){
      if(cancelled||current.dir==='cancel'){onCancel();return}
      if(current.dir==='up'||legacyDemo&&current.dir==='left')onDir(current.dir)
      onStop()
    }else if(!cancelled&&current.dir===null&&hasDraft)onConfirm?.()
  }
  const active=listening||held
  return <div className={`voice-btn-wrap ${active?'voice-btn-listening':''}`} data-direction={dir??undefined}>
    {active&&legacyDemo&&<div className="voice-fan" data-direction={dir??undefined} aria-hidden="true"><span className="voice-fan-sector voice-fan-up">发送对话</span><span className="voice-fan-sector voice-fan-left">批注</span><span className="voice-fan-sector voice-fan-cancel">取消</span></div>}
    {active&&!legacyDemo&&<div className="voice-gesture-hint" role="status">{dir==='cancel'?'松开取消本段':dir==='up'?(upSendsChat?'松开后发送对话':'松开后整理文本'):chatMode?'松开发送对话 · 左滑取消':(upSendsChat?'松开转文字 · 左滑取消 · 上滑发送':'松开转文字 · 左滑取消 · 上滑整理')}</div>}
    <button type="button" disabled={disabled&&!held} className={`voice-fab ${active?'mic-on':''}`} onPointerDown={down} onPointerMove={move} onPointerUp={event=>finish(event)} onPointerCancel={event=>finish(event,true)} onLostPointerCapture={event=>finish(event,true)} onContextMenu={event=>event.preventDefault()} onClick={event=>{if(event.detail===0&&hasDraft&&!disabled)onConfirm?.()}} aria-label={hasDraft?'点击完成，按住继续说话':demoMode?'按住说话（演示）':'按住说话'} title={hasDraft?'点击完成 · 按住继续说话':'按住说话'}>
      {active?(dir==='cancel'?<X size={24}/>:dir==='up'?<Sparkles size={24}/>:<span className="voice-wave" aria-hidden="true"><i/><i/><i/><i/><i/></span>):hasDraft?<Check size={25}/>:<Mic size={22}/>}
    </button>
  </div>
}
