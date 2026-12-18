import type { Point } from '../types'
export const SELECTION_MODE_KEY='circlenote.selection-mode.v1'
export const selectionModes=[{id:'freehand',label:'自定义圈选'},{id:'rectangle',label:'框选'},{id:'circle',label:'圆形圈选'}] as const
export type SelectionMode=typeof selectionModes[number]['id']
export function readSelectionMode(storage:Pick<Storage,'getItem'>):SelectionMode {
 try {const mode=storage.getItem(SELECTION_MODE_KEY);return selectionModes.some(m=>m.id===mode)?mode as SelectionMode:'freehand'}catch{return 'freehand'}
}
/** Same polygon is used for the live outline, hit testing, and saved annotation. */
export function selectionOutline(points:Point[],mode:SelectionMode):Point[] {
 if(mode==='freehand'||points.length<2)return points.slice()
 const a=points[0],b=points[points.length-1]
 if(mode==='rectangle')return [a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a].map(p=>({...p}))
 const side=Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y)),radius=side/2
 const cx=a.x+Math.sign(b.x-a.x||1)*radius,cy=a.y+Math.sign(b.y-a.y||1)*radius
 return Array.from({length:49},(_,i)=>({x:cx+radius*Math.cos(i*Math.PI/24),y:cy+radius*Math.sin(i*Math.PI/24)}))
}
