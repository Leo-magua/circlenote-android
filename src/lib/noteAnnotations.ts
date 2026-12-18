import type { ProjectHit } from './projectProjection'
import type { Point } from '../types'
export interface NoteAnnotation { id:string; hits?:ProjectHit[]; fingerprint?:string; quote:string; text:string; created:string; anchor?:Point; cardOffset?:Point; mark?:Point[]; collapsed?:boolean;size?:{width:number;height:number} }
export interface NoteCircleSelection { quote:string; hits?:ProjectHit[]; points:Point[] }
export function circleInDocument(points:Point[],offset:Point,scroll:Point):Point[] {
  return points.map(p=>({x:p.x+offset.x+scroll.x,y:p.y+offset.y+scroll.y}))
}
/** Place a small card beside the circle; keep it clear of the bottom voice control. */
export function annotationAnchor(points:Point[],bounds:{width:number;height:number},scroll:Point):Point {
  const x=Math.min(...points.map(p=>p.x))-scroll.x,minY=Math.min(...points.map(p=>p.y))-scroll.y,maxY=Math.max(...points.map(p=>p.y))-scroll.y
  const width=Math.min(238,Math.max(1,bounds.width-16)),height=132
  const below=maxY+12,limit=Math.max(8,bounds.height-height-80)
  const y=below<=limit?below:minY-height-12
  return {x:Math.max(8,Math.min(x,bounds.width-width-8))+scroll.x,y:Math.max(8,Math.min(y,limit))+scroll.y}
}
export function annotationViewport(anchor:Point,scroll:Point,bounds:{width:number;height:number},editing=false,size?:{width:number;height:number}) {
  const width=Math.min(size?.width??238,Math.max(1,bounds.width-16)),height=Math.min(size?.height??132,Math.max(1,bounds.height-16)),y=anchor.y-scroll.y
  const clampedY=Math.max(8,Math.min(y,Math.max(8,bounds.height-height)))
  return {x:Math.max(8,Math.min(anchor.x-scroll.x,bounds.width-width-8)),y:editing?clampedY:y,visible:editing||(y>-height&&y<bounds.height),width,height}
}
