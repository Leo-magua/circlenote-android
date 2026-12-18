import { useRef } from 'react'
export default function DirectoryResizeHandle({width,min,max,onChange,onStart,onEnd,onReset}: {width:number;min:number;max:number;onChange:(width:number,persist?:boolean)=>void;onStart:()=>void;onEnd:()=>void;onReset:()=>void}) {
  const drag=useRef<{id:number;x:number;width:number}|null>(null)
  return <div className="directory-resize-handle" role="separator" aria-label="调整文件目录宽度" aria-orientation="vertical" aria-valuemin={Math.round(min)} aria-valuemax={Math.round(max)} aria-valuenow={width} aria-controls="notebook-directory" tabIndex={0} title="拖动调整目录宽度，双击恢复默认" onDoubleClick={onReset}
    onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,x:e.clientX,width};onStart()}}
    onPointerMove={e=>{if(drag.current?.id===e.pointerId)onChange(drag.current.width+e.clientX-drag.current.x)}}
    onPointerUp={e=>{if(drag.current?.id!==e.pointerId)return;drag.current=null;onEnd();if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}
    onPointerCancel={()=>{if(drag.current){drag.current=null;onEnd()}}}
    onLostPointerCapture={()=>{if(drag.current){drag.current=null;onEnd()}}}
    onKeyDown={e=>{const step=e.shiftKey?40:16;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();onChange(width+(e.key==='ArrowLeft'?-step:step),true)}else if(e.key==='Home'||e.key==='End'){e.preventDefault();onChange(e.key==='Home'?min:max,true)}}}
  ><span aria-hidden="true"/></div>
}
