export type PanelBounds = { width:number; height:number }
export type PanelRect = { x:number; y:number; width:number; height:number }
export type PanelAction = 'move'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'|'nw'
export type SavedPanel = { rect:PanelRect; bounds:PanelBounds }
export const PANEL_LAYOUT_KEY='circlenote.chat-layout.v1'
const inset=8
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
function limits(bounds:PanelBounds) {
  const margin=Math.min(inset,bounds.width/4,bounds.height/4)
  const width=Math.max(1,bounds.width-margin*2),height=Math.max(1,bounds.height-margin*2)
  return {margin,width,height,minWidth:Math.min(300,width),minHeight:Math.min(360,height)}
}
export function fitPanel(rect:PanelRect,bounds:PanelBounds):PanelRect {
  const l=limits(bounds),width=clamp(rect.width,l.minWidth,l.width),height=clamp(rect.height,l.minHeight,l.height)
  return {x:clamp(rect.x,l.margin,bounds.width-l.margin-width),y:clamp(rect.y,l.margin,bounds.height-l.margin-height),width,height}
}
export function defaultPanel(bounds:PanelBounds):PanelRect {
  return fitPanel({x:bounds.width-390,y:10,width:380,height:bounds.height-106},bounds)
}
// Keep the relative position in the available space when the directory or screen changes.
export function reflowPanel(saved:SavedPanel,bounds:PanelBounds):PanelRect {
  const rect=fitPanel(saved.rect,bounds),old=limits(saved.bounds),next=limits(bounds)
  const ratio=(position:number,total:number,size:number,margin:number)=>clamp((position-margin)/Math.max(1,total-size-margin*2),0,1)
  return fitPanel({...rect,x:next.margin+ratio(saved.rect.x,saved.bounds.width,saved.rect.width,old.margin)*(bounds.width-rect.width-next.margin*2),y:next.margin+ratio(saved.rect.y,saved.bounds.height,saved.rect.height,old.margin)*(bounds.height-rect.height-next.margin*2)},bounds)
}
export function changePanel(start:PanelRect,action:PanelAction,dx:number,dy:number,bounds:PanelBounds):PanelRect {
  if(action==='move')return fitPanel({...start,x:start.x+dx,y:start.y+dy},bounds)
  const l=limits(bounds)
  let left=start.x,top=start.y,right=left+start.width,bottom=top+start.height
  if(action.includes('w'))left=clamp(left+dx,l.margin,right-l.minWidth)
  if(action.includes('e'))right=clamp(right+dx,left+l.minWidth,bounds.width-l.margin)
  if(action.includes('n'))top=clamp(top+dy,l.margin,bottom-l.minHeight)
  if(action.includes('s'))bottom=clamp(bottom+dy,top+l.minHeight,bounds.height-l.margin)
  return fitPanel({x:left,y:top,width:right-left,height:bottom-top},bounds)
}
export function readPanel(storage:Pick<Storage,'getItem'>,compact:boolean):SavedPanel|undefined {
  try {
    const value=JSON.parse(storage.getItem(PANEL_LAYOUT_KEY)||'null')?.[compact?'compact':'wide']
    if(!value||![value.rect?.x,value.rect?.y,value.rect?.width,value.rect?.height,value.bounds?.width,value.bounds?.height].every(Number.isFinite))return
    if(value.rect.width<=0||value.rect.height<=0||value.bounds.width<=0||value.bounds.height<=0)return
    return value
  }catch {return}
}
export function savePanel(storage:Pick<Storage,'getItem'|'setItem'>,compact:boolean,layout:SavedPanel|null) {
  try {
    let value:Record<string,unknown>={}
    try {const old=JSON.parse(storage.getItem(PANEL_LAYOUT_KEY)||'null');if(old&&typeof old==='object'&&!Array.isArray(old))value=old}catch { /* Recover malformed preferences. */ }
    if(layout)value[compact?'compact':'wide']=layout
    else delete value[compact?'compact':'wide']
    storage.setItem(PANEL_LAYOUT_KEY,JSON.stringify(value))
  }catch { /* Layout remains usable when browser storage is unavailable. */ }
}
