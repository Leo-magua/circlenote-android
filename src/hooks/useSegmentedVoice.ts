import {useEffect,useRef,useState} from 'react'
import {cloudVoiceReady,cloudVoiceTranscribe} from '../lib/cloudVoice'
import {encodeWav,audioFileToWav} from '../lib/voiceAudio'
import {VoiceSegmenter,VoiceSession} from '../lib/voiceSegments'
import type {VoiceProgress} from '../lib/voiceSegments'
interface Recording {stream:MediaStream;context:AudioContext;source:MediaStreamAudioSourceNode;processor:ScriptProcessorNode;segmenter:VoiceSegmenter;length:number;timer:number}
const empty:VoiceProgress={parts:[],text:'',recording:false,pending:0,failed:0,finished:false}
export function useSegmentedVoice(onText:(text:string)=>void){
  const [progress,setProgress]=useState(empty),[listening,setListening]=useState(false),[starting,setStarting]=useState(false),[error,setError]=useState(''),[visible,setVisible]=useState(false)
  const epoch=useRef(0),recording=useRef<Recording|null>(null),session=useRef<VoiceSession|null>(null),callback=useRef(onText),pending=useRef(false)
  useEffect(()=>{callback.current=onText},[onText])
  function release(r:Recording){clearTimeout(r.timer);r.processor.onaudioprocess=null;r.processor.disconnect();r.source.disconnect();r.stream.getTracks().forEach(t=>t.stop());void r.context.close()}
  function discard(){epoch.current++;pending.current=false;session.current?.cancel();session.current=null;if(recording.current)release(recording.current);recording.current=null}
  function cancel(){discard();setProgress(empty);setStarting(false);setListening(false);setVisible(false);setError('')}
  useEffect(()=>{const hide=()=>{if(document.hidden)cancel()};document.addEventListener('visibilitychange',hide);return()=>{document.removeEventListener('visibilitychange',hide);discard()}
  // Recording/session state is owned by refs and disposed on unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  function create(token:number){
    const next=new VoiceSession(async(audio,signal)=>{const result=await cloudVoiceTranscribe(audio,signal);if(!result)throw new Error('识别已取消');return result.text},value=>{if(token!==epoch.current)return;setProgress(value);if(value.finished){setVisible(false);if(!value.text)setError('没有检测到说话内容，请重试。')}},text=>{if(token===epoch.current)callback.current(text)})
    session.current=next;return next
  }
  function stop(){
    if(pending.current&&!recording.current){cancel();return}
    const r=recording.current;if(!r)return;recording.current=null;release(r);setListening(false)
    const tail=r.segmenter.flush();if(tail)session.current?.add(encodeWav(tail,r.context.sampleRate));session.current?.stop()
  }
  async function start(){
    if(pending.current||recording.current||progress.pending||progress.failed)return
    discard();const token=epoch.current;pending.current=true;setStarting(true);setError('');setProgress(empty);setVisible(true)
    let stream:MediaStream|null=null,context:AudioContext|null=null
    try{
      await cloudVoiceReady();if(token!==epoch.current)return
      if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('请在应用或 HTTPS 页面使用麦克风。')
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
      if(token!==epoch.current){stream.getTracks().forEach(t=>t.stop());return}
      context=new AudioContext();await context.resume();if(token!==epoch.current){stream.getTracks().forEach(t=>t.stop());void context.close();return}
      const jobs=create(token),source=context.createMediaStreamSource(stream),processor=context.createScriptProcessor(4096,1,1)
      const r:Recording={stream,context,source,processor,segmenter:new VoiceSegmenter(context.sampleRate),length:0,timer:window.setTimeout(stop,60000)};recording.current=r
      processor.onaudioprocess=event=>{if(recording.current!==r)return;const input=event.inputBuffer.getChannelData(0),remain=Math.max(0,Math.floor(r.context.sampleRate*60)-r.length),chunk=new Float32Array(input.subarray(0,remain));r.length+=chunk.length;const part=r.segmenter.push(chunk);if(part)jobs.add(encodeWav(part,r.context.sampleRate));if(r.length>=r.context.sampleRate*60)stop()}
      source.connect(processor);processor.connect(context.destination);setListening(true)
    }catch(e){stream?.getTracks().forEach(t=>t.stop());if(context)void context.close();if(token===epoch.current){setVisible(false);setError(e instanceof Error?e.message:'无法启用麦克风，请检查权限。')}}
    finally{if(token===epoch.current){pending.current=false;setStarting(false)}}
  }
  async function file(file:File){
    if(pending.current||recording.current||progress.pending||progress.failed)return
    discard();const token=epoch.current;pending.current=true;setStarting(true);setVisible(true);setError('');setProgress(empty)
    try{const wav=await audioFileToWav(file);if(token!==epoch.current)return;const jobs=create(token);jobs.add(wav);jobs.stop()}catch(e){if(token===epoch.current){setVisible(false);setError(e instanceof Error?e.message:'无法读取音频')}}finally{if(token===epoch.current){pending.current=false;setStarting(false)}}
  }
  return {start,stop,cancel,file,retry:()=>session.current?.retry(),canRetry:!listening&&progress.failed>0,listening,busy:!listening&&progress.pending>0,error,preview:progress.text,parts:progress.parts,previewVisible:visible,starting}
}
