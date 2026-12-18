import { useSegmentedVoice } from './useSegmentedVoice'
import { isOfflineApp, offlineTranscribe } from '../lib/nativeOffline'
import { cloudVoiceReady, cloudVoiceTranscribe, isCloudVoiceApp } from '../lib/cloudVoice'
import { useEffect, useRef, useState } from 'react'
import { audioFileToWav, encodeWav } from '../lib/voiceAudio'
interface Recording { stream: MediaStream; context: AudioContext; processor: ScriptProcessorNode; source: MediaStreamAudioSourceNode; chunks: Float32Array[]; length: number; timer: number }
function useBatchVoice(onText: (text: string)=>void) {
  const [listening,setListening]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState(''), [canRetry,setCanRetry]=useState(false)
  const recording=useRef<Recording|null>(null), generation=useRef(0), request=useRef<AbortController|null>(null), retryBlob=useRef<Blob|null>(null)
  const callback=useRef(onText), pending=useRef(false)
  useEffect(()=>{callback.current=onText},[onText])
  const close=(rec: Recording)=>{ clearTimeout(rec.timer); rec.processor.onaudioprocess=null;rec.processor.disconnect(); rec.source.disconnect(); rec.stream.getTracks().forEach(t=>t.stop()); void rec.context.close() }
  useEffect(()=>{
    const hide=()=>{if(document.hidden)cancel()}
    document.addEventListener('visibilitychange',hide)
    return()=>{document.removeEventListener('visibilitychange',hide);generation.current++;request.current?.abort();request.current=null;if(recording.current)close(recording.current);recording.current=null;retryBlob.current=null}
  // cancel reads only refs and stable state setters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  async function upload(blob: Blob) {
    if(request.current)return
    const controller=new AbortController(),token=++generation.current; request.current=controller
    setBusy(true);setError('');setCanRetry(false);retryBlob.current=blob
    const timer=window.setTimeout(()=>controller.abort(),isCloudVoiceApp?95000:isOfflineApp?180000:65000)
    try {
      let text=''
      if(isCloudVoiceApp){const result=await cloudVoiceTranscribe(blob,controller.signal);text=result?.text??''}
      else if (isOfflineApp) text=(await offlineTranscribe(blob)).text
      else {
        const response=await fetch('/api/circlenote/voice',{method:'POST',headers:{'Content-Type':'audio/wav'},body:blob,signal:controller.signal})
        const data=await response.json()
        if(!response.ok)throw new Error(data.error||'语音识别失败。')
        text=data.text??''
      }
      if(token!==generation.current)return
      if(controller.signal.aborted)throw new Error('timeout')
      if(!text.trim())throw new Error('没有识别到说话内容，请重试。')
      retryBlob.current=null;callback.current(text)
    } catch(reason) {
      if(token===generation.current){setError(controller.signal.aborted?'识别超时，请重试。':reason instanceof Error?reason.message:'语音识别失败。');setCanRetry(true)}
    } finally {
      clearTimeout(timer)
      if(request.current===controller){request.current=null;setBusy(false)}
    }
  }
  function cancel() { generation.current++;pending.current=false; const rec=recording.current; recording.current=null;if(rec)close(rec);request.current?.abort();request.current=null;retryBlob.current=null;setCanRetry(false);setListening(false);setBusy(false);setError('') }
  function stop() {
    generation.current++;pending.current=false;const rec=recording.current;recording.current=null;setListening(false)
    if(!rec)return
    close(rec)
    if(rec.length<rec.context.sampleRate*0.25){setError('录音太短，请按住按钮说话。');return}
    const samples=new Float32Array(rec.length);let offset=0;rec.chunks.forEach(chunk=>{samples.set(chunk,offset);offset+=chunk.length})
    void upload(encodeWav(samples,rec.context.sampleRate))
  }
  async function start() {
    if(request.current||pending.current||recording.current)return
    setError('');retryBlob.current=null;setCanRetry(false)
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){setError('当前地址无法启用麦克风，请使用应用或 HTTPS。');return}
    const token=++generation.current;pending.current=true
    let stream:MediaStream|null=null,context:AudioContext|null=null
    try {
      if(isCloudVoiceApp)await cloudVoiceReady()
      if(token!==generation.current)return
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
      if(token!==generation.current){stream.getTracks().forEach(t=>t.stop());return}
      context=new AudioContext();await context.resume()
      if(token!==generation.current){stream.getTracks().forEach(t=>t.stop());await context.close();return}
      const source=context.createMediaStreamSource(stream),processor=context.createScriptProcessor(4096,1,1)
      const rec:Recording={stream,context,source,processor,chunks:[],length:0,timer:window.setTimeout(stop,60000)}
      recording.current=rec
      processor.onaudioprocess=event=>{if(recording.current!==rec)return;const input=event.inputBuffer.getChannelData(0),remaining=Math.max(0,Math.floor(rec.context.sampleRate*60)-rec.length),chunk=new Float32Array(input.subarray(0,remaining));rec.chunks.push(chunk);rec.length+=chunk.length;if(!remaining)stop()}
      source.connect(processor);processor.connect(context.destination);setListening(true)
    } catch(reason) {stream?.getTracks().forEach(t=>t.stop());if(context)void context.close();if(token===generation.current)setError(reason instanceof Error&&isCloudVoiceApp&&reason.message.includes('设置')?reason.message:'无法启用录音，请检查麦克风权限及云端设置。')}
    finally {if(token===generation.current)pending.current=false}
  }
  async function file(file:File){if(request.current||recording.current||pending.current)return;const token=++generation.current;pending.current=true;try{setError('');const wav=await audioFileToWav(file);if(token===generation.current){pending.current=false;await upload(wav)}}catch(reason){if(token===generation.current)setError(reason instanceof Error?reason.message:'音频无法读取。')}finally{pending.current=false}}
  function retry(){const blob=retryBlob.current;if(blob&&!request.current)void upload(blob)}
  return {start,stop,cancel,file,retry,canRetry,listening,busy,error,preview:'',parts:[],previewVisible:false,starting:false}
}

export const useLocalVoice = isCloudVoiceApp ? useSegmentedVoice : useBatchVoice
