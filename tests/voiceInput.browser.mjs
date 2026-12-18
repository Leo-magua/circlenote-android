import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
const require=createRequire(import.meta.url)
const {chromium}=process.env.PLAYWRIGHT_MODULE?require(process.env.PLAYWRIGHT_MODULE):require('playwright')
const reports=[];mkdirSync('artifacts',{recursive:true})
const mock=`import {useRef,useState,useEffect} from 'react';
export function useLocalVoice(onText){
 const cb=useRef(onText);cb.current=onText;const generation=useRef(0),transcript=useRef('');useEffect(()=>()=>{generation.current++},[]);
 const [state,set]=useState({listening:false,starting:false,busy:false,preview:'',previewVisible:false,error:'',parts:[],canRetry:false});
 window.asr={advance(text){transcript.current=text;set(s=>({...s,preview:text,parts:[{index:0,state:'done',text,error:''}]}))},finish(){const token=generation.current;return()=>{if(token!==generation.current)return;set(s=>({...s,listening:false,busy:false,previewVisible:false}));cb.current(transcript.current)}}};
 return {...state,start:async()=>{window.starts=(window.starts||0)+1;generation.current++;transcript.current='';set(s=>({...s,listening:true,previewVisible:true,preview:'',parts:[],busy:false}))},stop:()=>{set(s=>({...s,listening:false,busy:true}));window.finishASR=window.asr.finish()},cancel:()=>{generation.current++;set(s=>({...s,listening:false,busy:false,previewVisible:false,preview:'',parts:[]}))},retry:()=>{},file:()=>{}}
}`
const entry=`import React,{useRef,useState}from'react';import{createRoot}from'react-dom/client';import{BrowserRouter}from'react-router';
import ResultDemo from './src/ResultDemo';import ChatProvider from './src/components/ChatProvider';import RealNoteReader from './src/components/RealNoteReader';import EditorVoiceInput from './src/components/EditorVoiceInput';
window.mount=(mode='reader')=>{window.voiceRoot?.unmount();localStorage.clear();localStorage.setItem("circlenote.voice-input-visible.v1","1");window.starts=0;if(mode==='demo'){delete window.SpeechRecognition;delete window.webkitSpeechRecognition;}
 function App(){const actions=useRef(null),editor=useRef(null),[body,setBody]=useState('# 标题\\n原来的正文');return <BrowserRouter><ChatProvider><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><header style={{padding:16,fontSize:15}}>CircleNote · 语音输入</header>{mode==='demo'?<ResultDemo initialBlocks={[]} title="语音交互演示" version="v3" active={true} view="result" original="演示正文" onShowResult={()=>{}} expanded={false}/>:mode==='reader'?<RealNoteReader id="voice-test" title="语音体验笔记" content="测试笔记的原始正文。" format=".txt" actionsRef={actions}/>:<div className="note-editor-body" style={{flex:1}}><textarea ref={editor} aria-label="笔记正文" value={body} onChange={e=>setBody(e.target.value)}/><EditorVoiceInput editorRef={editor} disabled={false} onChange={setBody}/></div>}</div></ChatProvider></BrowserRouter>}
 window.voiceRoot=createRoot(document.getElementById('root'));window.voiceRoot.render(<App/>);
};`
const bundled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:resolve('.')},bundle:true,format:'iife',jsx:'automatic',write:false,define:{'import.meta.env':'{}'},loader:{'.css':'empty','.svg':'dataurl'},plugins:[{name:'mock-asr',setup(b){b.onResolve({filter:/useLocalVoice$/},()=>({path:'asr',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:mock,loader:'tsx',resolveDir:resolve('.')}))}}]})
const css=['src/index.css','src/structure.css','src/components/voiceInput.css','src/components/ResultTimeline.css','src/spatial.css'].map(p=>readFileSync(p,'utf8')).join('\n')
const html='<meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'body{margin:0}#root{height:100dvh}.note-editor-body>textarea{width:90%;height:50%;margin:16px}</style><div id="root"></div><script>'+bundled.outputFiles[0].text+'</script>'
const server=createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(html)})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})})
try{
 const page=await browser.newPage({viewport:{width:390,height:780}})
 const errors=[];page.on('pageerror',error=>errors.push(error.message))
 let tidyRequests=0,chatRequests=[],cleanupFailure=false,delayCreation=false,releaseCreation
 await page.route('**/api/circlenote/**',async route=>{
  const url=route.request().url()
  if(url.endsWith('/chat')){
   const body=route.request().postDataJSON();if(body.note.id==='voice-draft')tidyRequests++;else chatRequests.push(body)
   if(delayCreation)await new Promise(r=>releaseCreation=r)
   await route.fulfill({json:{id:'a'.repeat(32)}});return
  }
  if(url.endsWith('/events')){await route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({id:'a'.repeat(32),state:cleanupFailure?'error':'completed',text:cleanupFailure?'partial':'这是整理后的文字。',...(cleanupFailure?{error:'模型暂不可用'}:{})})+'\n\n'});return}
  await route.fulfill({json:{providers:[{id:'hermes',available:true},{id:'codex',available:true}]}})
 })
 await page.goto(base);await page.evaluate(()=>window.mount())
 const mic=page.locator('.voice-fab'),text=page.getByRole('textbox',{name:'语音识别内容'})
 const start=async()=>{const box=await mic.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(510)}
 const advance=async value=>page.evaluate(value=>window.asr.advance(value),value)
 const finish=async()=>{await page.mouse.up();await page.evaluate(()=>window.finishASR());await page.waitForTimeout(30)}
 const transcript=async value=>{await start();await advance(value);await finish()}
 await mic.click();assert.equal(await page.evaluate(()=>window.starts),0)
 await start();await advance('这是一段连续识别的文字。')
 await page.waitForFunction(()=>document.querySelector('.voice-preview-text')?.value==='这是一段连续识别的文字。')
 const recordingBox=await mic.boundingBox();assert.ok(recordingBox.width>90)
 await page.mouse.move(recordingBox.x+recordingBox.width/2,recordingBox.y-90)
 await page.waitForTimeout(50)
 const upBox=await mic.boundingBox();assert.deepEqual(upBox,recordingBox)
 await page.mouse.move(recordingBox.x-85,recordingBox.y+recordingBox.height/2)
 await page.waitForTimeout(50)
 assert.deepEqual(await mic.boundingBox(),recordingBox)
 await page.mouse.move(recordingBox.x+recordingBox.width/2,recordingBox.y+recordingBox.height/2)
 await finish()
 assert.equal(tidyRequests,0)
 for(const label of ['插入最新批注','创建新批注','发送到 AI 对话'])await page.getByRole('button',{name:label,exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'插入最新批注',exact:true}).isDisabled(),true)
 assert.equal(await page.getByRole('button',{name:'打字编辑',exact:true}).count(),0)
 const compact=await page.evaluate(()=>{
  const bubble=document.querySelector('.voice-preview').getBoundingClientRect(),field=document.querySelector('.voice-preview-text').getBoundingClientRect(),actions=document.querySelector('.voice-preview-actions').getBoundingClientRect()
  return {height:bubble.height,bottomGap:bubble.bottom-field.bottom,actionsTop:actions.top,bubbleTop:bubble.top,actionsBottom:actions.bottom}
 })
 assert.ok(compact.height<100,JSON.stringify(compact));assert.ok(compact.bottomGap<=6,JSON.stringify(compact))
 assert.ok(compact.actionsTop<compact.bubbleTop&&compact.actionsBottom>compact.bubbleTop,JSON.stringify(compact))
 reports.push('quick tap does not record; live text; fixed controls; normal release exposes three destinations without a model call')
 await page.getByRole('button',{name:'创建新批注',exact:true}).click()
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('circlenote.interaction.v1:'+location.origin+':voice-test')).annotations.length===1)
 await transcript('第二段意见。')
 await page.getByRole('button',{name:'插入最新批注',exact:true}).click()
 const annotations=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('circlenote.interaction.v1:'+location.origin+':voice-test')).annotations)
 assert.equal((await annotations())[0].text,'这是一段连续识别的文字。第二段意见。')
 reports.push('new annotation is saved; latest annotation receives speech without replacing its existing content')
 await transcript('甲乙丙')
 await text.focus();await text.evaluate(el=>el.setSelectionRange(1,2))
 await start();await advance('新的');await finish()
 assert.equal(await text.inputValue(),'甲新的丙')
 await start();await advance('应当丢弃')
 let box=await mic.boundingBox();await page.mouse.move(box.x-100,box.y+box.height/2);await page.mouse.up()
 assert.equal(await text.inputValue(),'甲新的丙')
 reports.push('continue recording replaces the selected bubble range; left cancel retains the previous draft')
 await text.fill('第一行\n手动输入保留')
 await page.setViewportSize({width:390,height:380})
 await text.focus();await page.waitForTimeout(50)
 const panel=await page.locator('.voice-input').boundingBox();assert.ok(panel.y>=0&&panel.y+panel.height<=380)
 for(const label of ['取消语音草稿','点击完成，按住继续说话','插入最新批注','创建新批注','发送到 AI 对话']){
  const rect=await page.getByRole('button',{name:label,exact:true}).boundingBox();assert.ok(rect.y>=0&&rect.y+rect.height<=380)
 }
 await page.screenshot({path:'artifacts/voice-keyboard-390x380.png'})
 await page.setViewportSize({width:320,height:360});await page.waitForTimeout(40)
 const narrow=await page.locator('.voice-input').boundingBox();assert.ok(narrow.x>=0&&narrow.x+narrow.width<=320&&narrow.y>=0&&narrow.y+narrow.height<=360)
 reports.push('all text and controls fit 390×380 and 320×360 keyboard-sized viewports')
 await page.setViewportSize({width:390,height:780})
 await page.getByRole('button',{name:'发送到 AI 对话',exact:true}).click()
 await page.getByRole('textbox',{name:'AI 对话输入',exact:true}).waitFor()
 await page.waitForFunction(()=>document.querySelector('[aria-label="AI 对话输入"]')?.value==='');assert.equal(chatRequests.length,1);assert.equal(chatRequests[0].messages.at(-1).content,'第一行\n手动输入保留')
 assert.equal(tidyRequests,0);assert.equal((await annotations()).length,1)
 reports.push('conversation action sends the exact voice draft once and clears the composer without creating another annotation')
 await page.getByRole('button',{name:'关闭对话',exact:true}).click()
 await start();await advance('上滑直接发送的语音')
 let sendBox=await mic.boundingBox();await page.mouse.move(sendBox.x+sendBox.width/2,sendBox.y-90)
 await page.getByRole('status').filter({hasText:'松开后发送对话'}).waitFor()
 await page.mouse.up();assert.equal(chatRequests.length,1)
 await page.evaluate(()=>window.finishASR())
 await page.waitForTimeout(100)
 assert.equal(chatRequests.length,2);assert.equal(chatRequests[1].messages.at(-1).content,'上滑直接发送的语音');assert.equal(tidyRequests,0)
 reports.push('up release waits for the final ASR callback, then sends once without requiring another tap')
 await start();await advance('对话打开后松手就发送')
 await page.getByRole('status').filter({hasText:'松开发送对话 · 左滑取消'}).waitFor()
 await page.mouse.up();assert.equal(chatRequests.length,2)
 await page.evaluate(()=>window.finishASR());await page.waitForTimeout(100)
 assert.equal(chatRequests.length,3);assert.equal(chatRequests[2].messages.at(-1).content,'对话打开后松手就发送')
 assert.equal(await page.getByRole('textbox',{name:'AI 对话输入',exact:true}).inputValue(),'')
 reports.push('while AI chat is open, a normal hold and release automatically sends the final transcript once')
 await start();await advance('取消这一段，不要发送')
 const cancelBox=await mic.boundingBox();await page.mouse.move(cancelBox.x-100,cancelBox.y+cancelBox.height/2);await page.mouse.up();await page.waitForTimeout(50)
 assert.equal(chatRequests.length,3)
 reports.push('left cancellation in chat mode never sends the cancelled words')
 await start();await advance('切换对话后不应发送到新对话')
 await page.mouse.up();await page.evaluate(()=>{window.oldVoiceFinish=window.finishASR})
 await page.getByRole('button',{name:'打开对话列表',exact:true}).click()
 await page.getByRole('button',{name:'新建对话',exact:true}).click()
 await page.evaluate(()=>window.oldVoiceFinish());await page.waitForTimeout(60)
 assert.equal(chatRequests.length,3)
 reports.push('switching conversations cancels recognition and prevents a late transcript reaching the new conversation')


 await page.evaluate(()=>window.mount('editor'))
 await start();await advance('这个这个是口述文本')
 box=await mic.boundingBox();await page.mouse.move(box.x+box.width/2,box.y-90);await finish()
 await page.waitForFunction(()=>document.querySelector('.voice-preview-text')?.value==='这是整理后的文字。')
 assert.equal(tidyRequests,1)
 await page.getByRole('button',{name:'撤销整理',exact:true}).click()
 assert.equal(await text.inputValue(),'这个这个是口述文本')
 await page.screenshot({path:'artifacts/voice-ready-390x780.png'})
 await page.getByRole('button',{name:'取消语音草稿',exact:true}).click()
 cleanupFailure=true
 await start();await advance('失败时保留这段原文')
 box=await mic.boundingBox();await page.mouse.move(box.x+box.width/2,box.y-90);await finish()
 await page.getByRole('alert').filter({hasText:'模型暂不可用'}).waitFor()
 assert.equal(await text.inputValue(),'失败时保留这段原文')
 reports.push('up release invokes isolated cleanup; undo restores raw text; model failure retains original text')
 await page.getByRole('button',{name:'取消语音草稿',exact:true}).click()
 cleanupFailure=false;delayCreation=true
 await start();await advance('不要恢复被取消的整理')
 box=await mic.boundingBox();await page.mouse.move(box.x+box.width/2,box.y-90);await finish()
 await page.waitForFunction(()=>document.querySelector('.voice-preview-status')?.textContent.includes('正在整理'))
 await page.getByRole('button',{name:'取消语音草稿',exact:true}).click()
 releaseCreation();await page.waitForTimeout(80)
 assert.equal(await text.count(),0)
 reports.push('cancel during model job creation never restores a late cleanup result')
 await transcript('切换应用后保留草稿')
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))})
 assert.equal(await text.inputValue(),'切换应用后保留草稿')
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))})
 reports.push('switching apps cancels active work without erasing committed or typed draft text')
 await page.evaluate(()=>window.mount('editor'))
 const body=page.getByRole('textbox',{name:'笔记正文',exact:true})
 await body.focus();await body.evaluate(el=>el.setSelectionRange(5,7))
 await transcript('新的')
 assert.equal(await page.getByRole('button',{name:'插入正文',exact:true}).count(),1)
 await page.getByRole('button',{name:'插入正文',exact:true}).click()
 assert.equal(await body.inputValue(),'# 标题\n新的的正文')
 reports.push('Markdown editor keeps its original body selection while editing the speech bubble')
 await page.evaluate(()=>window.mount('demo'))
 await start();let demoBox=await mic.boundingBox();await page.mouse.move(demoBox.x+demoBox.width/2,demoBox.y-90);await page.mouse.up()
 await page.waitForFunction(()=>document.querySelector('.chat-msg-user')||[...document.querySelectorAll('.chat-message')].some(el=>el.textContent.includes('这一段再精简一些')))
 reports.push('legacy demo up gesture sends recognized speech directly instead of leaving it in the composer')
 const demoBefore=await page.locator('.chat-msg-user').count()
 await start();await page.mouse.up();await page.waitForTimeout(50)
 assert.equal(await page.locator('.chat-msg-user').count(),demoBefore+1)
 reports.push('legacy demo normal hold and release in conversation sends immediately too')

 assert.deepEqual(errors,[])
 writeFileSync('artifacts/voice-input-verification.json',JSON.stringify({asr:'mock',cleanup:'mock HTTP/SSE',checks:reports},null,2))
 console.log(JSON.stringify({passed:reports.length,checks:reports},null,2))
}finally{await browser.close();await new Promise(r=>server.close(r))}
