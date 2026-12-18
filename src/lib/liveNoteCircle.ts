import type { Point } from '../types'
/** Paint in the app document, outside sandboxed/authored HTML styles. */
export function paintLiveNoteCircle(surface:SVGSVGElement,points:Point[]|null) {
  const ring=surface.querySelector('circle')!,line=surface.querySelector('polyline')!
  if(!points?.length){surface.style.visibility='hidden';line.setAttribute('points','');ring.style.display='none';return}
  surface.style.visibility='visible'
  if(points.length===1){ring.style.display='';ring.setAttribute('cx',String(points[0].x));ring.setAttribute('cy',String(points[0].y));line.setAttribute('points','')}
  else{ring.style.display='none';line.setAttribute('points',points.map(p=>`${p.x},${p.y}`).join(' '))}
}
