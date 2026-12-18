import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'cn-draft-'))
const bundled=buildSync({stdin:{contents:`export * from './src/lib/voiceDraft';export * from './src/services/voiceCleanup'`,resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env':'{}'}})
const file=join(dir,'api.cjs');writeFileSync(file,bundled.outputFiles[0].contents)
const {voiceGesture,mergeVoiceDraft,voicePanelBounds,cleanupVoiceText}=createRequire(import.meta.url)(file)
rmSync(dir,{recursive:true,force:true})
test('left cancels, up cleans text, and small or outward movement has no destination',()=>{
 assert.equal(voiceGesture(-70,-10),'cancel');assert.equal(voiceGesture(-10,-70),'up')
 assert.equal(voiceGesture(-70,-70),'cancel');assert.equal(voiceGesture(-20,-21),null)
 assert.equal(voiceGesture(70,70),null);assert.equal(voiceGesture(-20,-90),'up')
})
test('continuing speech replaces the selected range and keeps typed line breaks',()=>{
 assert.deepEqual(mergeVoiceDraft({source:'第一行\n这里结束。',start:6,end:6},'继续'),{text:'第一行\n这里继续结束。',cursor:8})
 assert.deepEqual(mergeVoiceDraft({source:'Hello old world',start:6,end:9},'new'),{text:'Hello new world',cursor:9})
 assert.deepEqual(mergeVoiceDraft({source:'甲😀乙',start:3,end:3},'丙'),{text:'甲😀丙乙',cursor:4})
})
test('panel fits the keyboard visual viewport and desktop note bounds',()=>{
 const host={left:260,right:1200,top:80,bottom:800}
 assert.deepEqual(voicePanelBounds(host,{left:0,top:0,width:1200,height:800}),{left:798,top:88,bottom:788,width:390})
 const keyboard=voicePanelBounds({left:0,right:390,top:60,bottom:800},{left:0,top:40,width:390,height:340})
 assert.deepEqual(keyboard,{left:12,top:68,bottom:368,width:366})
})
function fake(overrides={}){
 const calls={cancel:[],bodies:[]}
 const api={ready:async()=>'/test',create:async(base,body)=>{calls.bodies.push(body);return{id:'job'}},stream:async(base,id,signal,cb)=>{cb({state:'running',text:'partial'});cb({state:'completed',text:'整理后的正文。'})},cancel:async(base,id)=>calls.cancel.push(id),...overrides}
 return {api,calls}
}
test('cleanup is an isolated model turn and accepts only completed text',async()=>{
 const {api,calls}=fake();const result=await cleanupVoiceText('原始口述','hermes',new AbortController().signal,api)
 assert.equal(result,'整理后的正文。');assert.equal(calls.bodies.length,1)
 const body=calls.bodies[0];assert.equal(body.provider,'hermes');assert.deepEqual(body.contexts,[])
 assert.equal(body.content,'');assert.ok(!('revisionSource' in body));assert.equal(body.messages.length,1)
 assert.match(body.messages[0].content,/原始口述/);assert.equal(calls.cancel.length,0)
})
test('failed or incomplete cleanup never returns partial model output',async()=>{
 for(const state of ['error','cancelled','running']){
  const {api}=fake({stream:async(base,id,signal,cb)=>cb({state,text:'partial',error:'模型不可用'})})
  await assert.rejects(cleanupVoiceText('原文','hermes',new AbortController().signal,api),/模型不可用|原文/)
 }
})
test('a job created after cancellation is cancelled and never streamed',async()=>{
 const controller=new AbortController();let finish,started,streamed=false
 const startedPromise=new Promise(r=>started=r)
 const {api,calls}=fake({create:async()=>{started();return await new Promise(r=>finish=r)},stream:async()=>{streamed=true}})
 const result=cleanupVoiceText('原文','hermes',controller.signal,api)
 await startedPromise;controller.abort();finish({id:'late-job'})
 await assert.rejects(result,{name:'AbortError'});assert.ok(calls.cancel.includes('late-job'));assert.equal(streamed,false)
})
test('aborted cleanup does not dispatch even the model settings request',async()=>{
 const controller=new AbortController();controller.abort();let called=false
 const {api}=fake({ready:async()=>{called=true;return'/test'}})
 await assert.rejects(cleanupVoiceText('原文','hermes',controller.signal,api),{name:'AbortError'});assert.equal(called,false)
})
