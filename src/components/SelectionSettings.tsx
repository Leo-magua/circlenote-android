import { useState } from 'react'
import { Spline, RectangleHorizontal, Circle } from 'lucide-react'
import { readSelectionMode, SELECTION_MODE_KEY, selectionModes } from '../lib/selectionPreferences'
import type { SelectionMode } from '../lib/selectionPreferences'
export default function SelectionSettings(){
 const [mode,setMode]=useState(()=>readSelectionMode(localStorage)),[error,setError]=useState('')
 const icons={freehand:Spline,rectangle:RectangleHorizontal,circle:Circle}
 function choose(next:SelectionMode){try{localStorage.setItem(SELECTION_MODE_KEY,next);setMode(next);setError('')}catch{setError('无法保存圈选方式，请重试。')}}
 return <section className="selection-settings" aria-label="圈选设置"><h2>圈选方式</h2><div className="selection-options" role="radiogroup" aria-label="圈选方式">{selectionModes.map(item=>{const Icon=icons[item.id];return <label key={item.id} className={mode===item.id?'selected':''}><input type="radio" name="selection-mode" checked={mode===item.id} onChange={()=>choose(item.id)}/><Icon size={21}/><span>{item.label}</span></label>})}</div><p>在预览正文中按住约半秒，再拖动圈选；松开后添加批注。轻扫仍可滚动。</p>{error&&<p role="alert">{error}</p>}</section>
}
