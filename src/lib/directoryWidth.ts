export const DIRECTORY_WIDTH_KEY='circlenote.directory-width.v1'
export interface DirectoryWidths {expanded:number;drawer:number}
export const defaultDirectoryWidths:DirectoryWidths={expanded:320,drawer:320}
export function directoryBounds(available:number,expanded:boolean) {
  const max=Math.max(0,Math.min(720,available-(expanded?280:24)))
  return {min:Math.min(220,max),max}
}
export function fitDirectoryWidth(value:number,available:number,expanded:boolean) {
  const bounds=directoryBounds(available,expanded)
  return Math.round(Math.max(bounds.min,Math.min(Number.isFinite(value)?value:defaultDirectoryWidths[expanded?'expanded':'drawer'],bounds.max)))
}
export function readDirectoryWidths(storage:Pick<Storage,'getItem'>):DirectoryWidths {
  try {
    const saved=JSON.parse(storage.getItem(DIRECTORY_WIDTH_KEY)??'null')
    return {expanded:Number.isFinite(saved?.expanded)?Math.max(220,Math.min(720,saved.expanded)):defaultDirectoryWidths.expanded,drawer:Number.isFinite(saved?.drawer)?Math.max(220,Math.min(720,saved.drawer)):320}
  }catch{return {...defaultDirectoryWidths}}
}
