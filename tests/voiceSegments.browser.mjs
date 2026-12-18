import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const entry=`import React from 'react';import{createRoot}from'react-dom/client';import VoiceInput from './src/components/VoiceInput';
localStorage.setItem('circlenote.voice-input-visible.v1','1');window.requests=[];window.cancels=0;window.stops=0;
window.CloudAsr={getSettings:async()=>({active:'stepfun',profiles:{stepfun:{provider:'stepfun',keyConfigured:true}}}),transcribe:args=>new Promise(resolve=>window.requests.push({args,resolve})),cancel:async()=>{window.cancels++}};
Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>window.stops++}]})}});
window.AudioContext=class {sampleRate=1000;resume=async()=>{};close=async()=>{};createMediaStreamSource(){return{connect(){},disconnect(){}}}createScriptProcessor(){return window.processor={connect(){},disconnect(){},onaudioprocess:null}}};
window.feed=n=>window.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(n).fill(.1)}});
window.resolvePart=(index,text)=>window.requests[index].resolve({text});window.inserted=[];
createRoot(document.getElementById('root')).render(<div style={{height:'100dvh',position:'relative'}}><VoiceInput onInsert={(target,text)=>{window.inserted.push({target,text});return true}}/></div>);`
const bundled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:resolve('.')},bundle:true,format:'iife',jsx:'automatic',write:false,define:{'import.meta.env':JSON.stringify({VITE_CLOUD_VOICE:'1'})},loader:{'.css':'empty','.svg':'dataurl'},plugins:[{name:'native-audio',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const Capacitor={getPlatform:()=> 'web'};export const CapacitorHttp={};export const registerPlugin=name=>new Proxy({}, {get:(_,key)=>(...args)=>window[name]?.[key](...args)});`}))}}]})
const css=['src/index.css','src/structure.css','src/components/voiceInput.css','src/components/ResultTimeline.css','src/spatial.css'].map(p=>readFileSync(p,'utf8')).join('\n')
const server=createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'body{margin:0}</style><div id="root"></div><script>'+bundled.outputFiles[0].text+'</script>')})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})})
const checks=[]
try{
 const page=await browser.newPage({viewport:{width:390,height:780}}),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:'+server.address().port)
 const mic=page.locator('.voice-fab'),text=page.getByRole('textbox',{name:'语音识别内容'})
 const hold=async()=>{const b=await mic.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.waitForTimeout(510)}
 await hold();await page.evaluate(()=>window.feed(4000))
 await page.waitForFunction(()=>window.requests.length===1)
 await page.evaluate(()=>window.resolvePart(0,'第一段'))
 await page.waitForFunction(()=>document.querySelector('.voice-preview-text')?.value==='第一段')
 assert.equal(await page.getByRole('button',{name:'创建新批注',exact:true}).count(),0)
 await page.evaluate(()=>window.feed(400));await page.mouse.up()
 await page.waitForFunction(()=>window.requests.length===2)
 assert.equal(await page.getByRole('button',{name:'创建新批注',exact:true}).count(),0)
 await page.evaluate(()=>window.resolvePart(1,'第二段。'))
 await page.waitForFunction(()=>document.querySelector('.voice-preview-text')?.value==='第一段第二段。')
 await page.getByRole('button',{name:'创建新批注',exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.stops),1)
 checks.push('real segmented hook streams first audio chunk before release and waits for final chunk before enabling destinations')
 await text.focus();await text.evaluate(el=>el.setSelectionRange(3,3))
 await hold();await page.evaluate(()=>window.feed(4000))
 await page.waitForFunction(()=>window.requests.length===3)
 await page.evaluate(()=>window.resolvePart(2,'中间'))
 await page.waitForFunction(()=>document.querySelector('.voice-preview-text')?.value==='第一段中间第二段。')
 await page.mouse.up()
 await page.getByRole('button',{name:'创建新批注',exact:true}).waitFor()
 assert.equal(await text.inputValue(),'第一段中间第二段。')
 checks.push('real recognition completion inserts subsequent speech into the retained bubble cursor')
 await hold();await page.evaluate(()=>window.feed(4000))
 await page.waitForFunction(()=>window.requests.length===4)
 const b=await mic.boundingBox();await page.mouse.move(b.x-100,b.y+b.height/2);await page.mouse.up()
 await page.evaluate(()=>window.resolvePart(3,'取消后迟到的文字'))
 await page.waitForTimeout(50)
 assert.equal(await text.inputValue(),'第一段中间第二段。')
 assert.ok(await page.evaluate(()=>window.cancels)>0)
 await page.getByRole('button',{name:'创建新批注',exact:true}).click()
 assert.deepEqual(await page.evaluate(()=>window.inserted),[{target:'new',text:'第一段中间第二段。'}])
 checks.push('left gesture cancels the native ASR request and ignores late transcription while retaining the existing draft')
 assert.deepEqual(errors,[])
 mkdirSync('artifacts',{recursive:true});writeFileSync('artifacts/voice-segments-verification.json',JSON.stringify({audio:'synthetic PCM',provider:'mock native CloudAsr',hook:'production useSegmentedVoice',checks},null,2))
 console.log(JSON.stringify({passed:checks.length,checks},null,2))
}finally{await browser.close();await new Promise(r=>server.close(r))}
