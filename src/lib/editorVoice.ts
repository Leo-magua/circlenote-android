/** Replace only the selected source range, retaining Markdown whitespace verbatim. */
export function insertEditorVoice(source:string,text:string,start:number,end:number){
 const from=Math.max(0,Math.min(source.length,Number.isFinite(start)?Math.trunc(start):source.length))
 const to=Math.max(from,Math.min(source.length,Number.isFinite(end)?Math.trunc(end):from))
 return {content:source.slice(0,from)+text+source.slice(to),cursor:from+text.length}
}
