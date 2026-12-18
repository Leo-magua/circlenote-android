/** Combine recognition chunks without making each audio boundary a paragraph.
 * Preserve the user's draft (including deliberate newlines); only ASR chunks
 * are flattened by joinVoiceSegments. This does not rewrite spoken content.
 */
export function appendVoiceText(left:string,right:string):string {
  if(!left)return right
  if(!right)return left
  if(/\s$/.test(left)||/^\s/.test(right))return left+right
  const cjk=/[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7af]/u
  const end=Array.from(left).at(-1)!,start=Array.from(right)[0]
  const mixed=(/\p{Script=Han}/u.test(end)&&/[A-Za-z]/.test(start))||(/[A-Za-z]/.test(end)&&/\p{Script=Han}/u.test(start))
  const space=mixed||!cjk.test(end)&&!cjk.test(start)&&/[\p{L}\p{N}.!?;:,%\])”’]$/u.test(end)&&/^[\p{L}\p{N}(“"]/u.test(start)
  return left+(space?' ':'')+right
}
export function joinVoiceSegments(parts:readonly string[]):string {
  return parts.map(text=>text.trim().replace(/\s+/gu,' ').replace(/([\u2e80-\u9fff，。！？、；：]) +(?=[\u2e80-\u9fff，。！？、；：])/gu,'$1')).filter(Boolean).reduce(appendVoiceText,'')
}

/** Energy based pause segmentation, reused from Voice Lab; not word streaming ASR. */
export class VoiceSegmenter {
  private chunks:Float32Array[]=[]
  private samples=0;private silence=0;private voiced=0;private started=false
  readonly rate:number;readonly maxSeconds:number;readonly pauseMs:number;readonly threshold:number
  constructor(rate:number,maxSeconds=4,pauseMs=800,threshold=.012){this.rate=rate;this.maxSeconds=maxSeconds;this.pauseMs=pauseMs;this.threshold=threshold}
  push(chunk:Float32Array):Float32Array|null {
    const level=Math.sqrt(chunk.reduce((sum,n)=>sum+n*n,0)/Math.max(1,chunk.length))
    this.chunks.push(chunk);this.samples+=chunk.length
    if(level>=this.threshold){this.started=true;this.voiced+=chunk.length;this.silence=0}else this.silence+=chunk.length
    if(!this.started)while(this.samples>this.rate*.25&&this.chunks.length>1)this.samples-=this.chunks.shift()!.length
    return this.started&&(this.silence>=this.rate*this.pauseMs/1000||this.samples>=this.rate*this.maxSeconds)?this.flush():null
  }
  flush():Float32Array|null {
    let result:Float32Array|null=null
    if(this.voiced>=this.rate*.15){result=new Float32Array(this.samples);let offset=0;for(const part of this.chunks){result.set(part,offset);offset+=part.length}}
    this.chunks=[];this.samples=0;this.silence=0;this.voiced=0;this.started=false;return result
  }
}
export interface VoicePart {index:number;state:'queued'|'working'|'done'|'failed';text:string;error:string}
export interface VoiceProgress {parts:VoicePart[];text:string;recording:boolean;pending:number;failed:number;finished:boolean}
/** Commits exactly once after release and all parts succeed. Retries never re-upload successful parts. */
export class VoiceSession {
  private parts:(VoicePart&{audio:Blob|null})[]=[]
  private active:AbortController|null=null
  private stopped=false;private cancelled=false;private committed=false;private running=false
  private recognize:(audio:Blob,signal:AbortSignal)=>Promise<string>;private changed:(value:VoiceProgress)=>void;private commit:(text:string)=>void
  constructor(recognize:(audio:Blob,signal:AbortSignal)=>Promise<string>,changed:(value:VoiceProgress)=>void,commit:(text:string)=>void){this.recognize=recognize;this.changed=changed;this.commit=commit}
  snapshot():VoiceProgress {return {parts:this.parts.map(p=>({index:p.index,state:p.state,text:p.text,error:p.error})),text:joinVoiceSegments(this.parts.filter(p=>p.state==='done').map(p=>p.text)),recording:!this.stopped,pending:this.parts.filter(p=>p.state==='queued'||p.state==='working').length,failed:this.parts.filter(p=>p.state==='failed').length,finished:this.committed}}
  add(audio:Blob){if(this.cancelled||this.stopped)return;this.parts.push({index:this.parts.length,state:'queued',text:'',error:'',audio});this.notify();void this.drain()}
  stop(){if(this.cancelled||this.stopped)return;this.stopped=true;this.notify();void this.drain()}
  retry(){if(this.cancelled||!this.stopped)return;for(const p of this.parts)if(p.state==='failed'){p.state='queued';p.error=''}this.notify();void this.drain()}
  cancel(){this.cancelled=true;this.active?.abort();this.parts=[]}
  private notify(){if(!this.cancelled)this.changed(this.snapshot())}
  private async drain(){
    if(this.running||this.cancelled||this.committed)return
    this.running=true
    try {
      let part=this.parts.find(p=>p.state==='queued')
      while(part&&!this.cancelled){
        part.state='working';this.active=new AbortController();this.notify()
        const timer=setTimeout(()=>this.active?.abort(),95000)
        try{const text=await this.recognize(part.audio!,this.active.signal);if(this.cancelled)return;if(this.active.signal.aborted)throw new Error('识别超时');if(!text.trim())throw new Error('这一段没有识别到文字');part.text=text.trim();part.state='done';part.audio=null}
        catch(e){if(this.cancelled)return;part.state='failed';part.error=e instanceof Error?e.message:'识别失败'}
        finally{clearTimeout(timer);this.active=null}
        this.notify();part=this.parts.find(p=>p.state==='queued')
      }
      if(this.stopped&&!this.cancelled&&!this.parts.some(p=>p.state!=='done')){
        const text=this.snapshot().text;this.committed=true;this.notify();if(text)this.commit(text)
      }
    }finally{this.running=false}
  }
}
