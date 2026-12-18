import type { PanelAction, PanelBounds, PanelRect } from './chatPanelLayout'
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
export function fitAnnotation(rect:PanelRect,bounds:PanelBounds):PanelRect {
  const margin=Math.min(8,bounds.width/4,bounds.height/4),maxWidth=Math.max(1,bounds.width-margin*2),maxHeight=Math.max(1,bounds.height-margin*2)
  const width=clamp(rect.width,Math.min(180,maxWidth),maxWidth),height=clamp(rect.height,Math.min(100,maxHeight),maxHeight)
  return {x:clamp(rect.x,margin,bounds.width-margin-width),y:clamp(rect.y,margin,bounds.height-margin-height),width,height}
}
export function resizeAnnotation(start:PanelRect,edge:PanelAction,dx:number,dy:number,bounds:PanelBounds):PanelRect {
  const fitted=fitAnnotation(start,bounds)
  if(edge==='move')return fitAnnotation({...fitted,x:fitted.x+dx,y:fitted.y+dy},bounds)
  const margin=Math.min(8,bounds.width/4,bounds.height/4),minWidth=Math.min(180,bounds.width-margin*2),minHeight=Math.min(100,bounds.height-margin*2)
  let left=fitted.x,top=fitted.y,right=left+fitted.width,bottom=top+fitted.height
  if(edge.includes('w'))left=clamp(left+dx,margin,right-minWidth)
  if(edge.includes('e'))right=clamp(right+dx,left+minWidth,bounds.width-margin)
  if(edge.includes('n'))top=clamp(top+dy,margin,bottom-minHeight)
  if(edge.includes('s'))bottom=clamp(bottom+dy,top+minHeight,bounds.height-margin)
  return fitAnnotation({x:left,y:top,width:right-left,height:bottom-top},bounds)
}
